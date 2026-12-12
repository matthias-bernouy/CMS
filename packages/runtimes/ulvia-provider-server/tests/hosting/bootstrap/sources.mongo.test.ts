import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ClusterLogs } from "@bernouy/observability/cluster";
import { MetricsWindow } from "@bernouy/monitoring";
import { processSampler } from "../../../src/runtime/gateway/operator/process";
import { clusterJournalDirectory } from "../../../src/runtime/gateway/operator/journals";
import { NOOP_LOGGER } from "@bernouy/logging";
import { LocalSourceReleases, InMemorySourceCatalogue, planSourcePublications } from "@bernouy/repository/sources";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { HttpProviderRepository } from "@bernouy/repository/providers/http";
import { ProviderManagement } from "@bernouy/repository/providers/management";
import { contentMongo } from "../../../../../../tests/integration/content/mongo";
import { ownerFixture } from "../../../../../features/repository/tests/repository-http/publicationFixtures";
import { repositoryFixture } from "../../provider-contracts/official/fixture";
import { hostingRuntimeFixture } from "../runtime-fixture";
import { createProviderStores } from "../../../src/runtime/stores/providerStores";
import { instanceMongoUrl } from "../../../src/runtime/stores/storageRoots";
import { createProviderGateway } from "../../../src/runtime/gateway/createProviderGateway";
import { readRemoteProviderReport } from "../../../src/runtime/gateway/providers/readReport";
import { providerAdministration } from "../../../src/runtime/gateway/providers/administration";
import { sourceTestTransport } from "./sources/transport";
import { sourceConnectionRefusals } from "./sources/refusals";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "Registry Content Source connects, pairs, selects, invokes and reconnects against the real shared host",
    async () => {
        const mongo = await contentMongo();
        const root = await mkdtemp(join(tmpdir(), "ulvia-source-connect-"));
        const registry = await ownerFixture(root, "ulvia");
        const f = await hostingRuntimeFixture(mongo.url);
        let provider: Awaited<ReturnType<typeof f.startProvider>> | undefined;
        let stores: Awaited<ReturnType<typeof createProviderStores>> | undefined;
        try {
            const snapshot = await repositoryFixture();
            const remote = new LocalSourceReleases(root);
            for (const source of await planSourcePublications(new InMemorySourceCatalogue(), snapshot.sources)) {
                await remote.publish(source);
            }
            const request = (url: URL, init: RequestInit) => registry.application.handle(new Request(url, init));
            const client = new RemoteRepositoryClient("https://repository.example", registry.credential, { request });
            const content = snapshot.sources.find(({ release }) => release.sourceId === "ulvia/cms.content")!;
            expect(
                (
                    await client.pull({
                        kind: "source",
                        publisherId: "ulvia",
                        id: content.release.sourceId,
                        version: content.release.version,
                    })
                ).expectedDigest,
            ).toBe(content.digest);
            f.host.monitoring = {
                authority: f.hosting.services.authority,
                logs: new ClusterLogs({
                    directory: clusterJournalDirectory(f.client, f.instances),
                    cursorKey: f.env.CMS_SESSION_SECRET,
                    scopeId: "source-connection-test",
                }),
                metrics: new MetricsWindow(),
                process: processSampler(),
            };
            const control = await f.hosting.initialize();
            const wire = sourceTestTransport();
            f.host.transport = wire.transport;
            wire.release();
            provider = await f.startProvider(wire.port);
            const credentials = (await f.credentials.read(control.instance.id))!;
            stores = await createProviderStores(
                {
                    instanceId: control.instance.id,
                    MONGO_URL: instanceMongoUrl(mongo.url, control.instance.storageKey),
                    CMS_FILES_DIR: join(f.env.CMS_FILES_DIR, control.instance.storageKey),
                    CMS_PUBLIC_URL: control.instance.cmsUrl,
                    CMS_SESSION_SECRET: credentials.sessionSecret,
                    CMS_KEK: {
                        activeKeyId: "instance",
                        keysHex: { instance: credentials.kekHex },
                        rotateOnStart: false,
                    },
                },
                NOOP_LOGGER,
            );
            const gateway = await createProviderGateway(
                stores,
                "default",
                {
                    readReport: (endpoint, token, source) =>
                        readRemoteProviderReport(endpoint, token, wire.network, source),
                    reportFailure: (_id, error) => {
                        throw error;
                    },
                },
                wire.network,
            );
            const management = new ProviderManagement(gateway, stores.contractSecrets.installations, {
                sourceCatalogue: stores.sourceReleases,
                sources: [new HttpProviderRepository("registry", "https://repository.example", { request })],
                readReport: (endpoint, token, source) =>
                    readRemoteProviderReport(endpoint, token, wire.network, source),
            });
            const administration = providerAdministration(
                stores,
                gateway,
                management,
                control.instance.gatewayUrl,
                wire.network,
            );
            const entry = (await administration.catalogue()).find(({ id }) => id === content.release.sourceId)!;
            await administration.importReference({ repositoryId: "registry", ...entry });
            const input = {
                providerId: entry.id,
                version: entry.version,
                endpoint: f.env.ULVIA_PROVIDER_PUBLIC_URL,
                token: credentials.invocationSecret,
            };
            const preview = await administration.preview(input, "test:admin");
            expect(preview.providerId).toBe(content.release.sourceId);
            const approved = await administration.approve(preview.ticket, "test:admin");
            const installed = (await stores.installations.get({
                siteId: "default",
                installationId: approved.installationId,
            }))!;
            expect(installed.installation.gatewayTokenRef).toBeString();
            expect(installed.observation?.report.implementations).toHaveLength(1);
            expect(installed.observation?.report.providerId).toBe(content.release.sourceId);
            const api = (await stores.releases.get(entry.id, entry.version))!;
            await management.selectContract({
                installationId: approved.installationId,
                contractId: entry.id,
                version: entry.version,
                digest: api.admission.digest,
            });
            const [administrator] = await gateway.administrators.list();
            const invoke = () =>
                gateway.invoker.invoke({
                    siteId: "default",
                    contractId: entry.id,
                    capabilityId: "pages.list",
                    input: {},
                    actor: { kind: "administrator", subjectId: administrator! },
                });
            expect((await invoke()).output).toMatchObject({ items: [] });
            await management.refreshObservation(approved.installationId);
            const current = (await stores.installations.get({
                siteId: "default",
                installationId: approved.installationId,
            }))!;
            const reconnect = await administration.preview(
                { ...input, installationId: approved.installationId, revision: current.revision },
                "test:admin",
            );
            expect((await administration.approve(reconnect.ticket, "test:admin")).operation).toBe("reconnect");
            expect((await invoke()).output).toMatchObject({ items: [] });
            await sourceConnectionRefusals(f, control.instance, content, credentials, stores, wire);
        } finally {
            await stores?.mongo.close();
            await provider?.stop();
            await f.close();
            await registry.application.close();
            await rm(root, { recursive: true, force: true });
            await mongo.close();
        }
    },
    120_000,
);

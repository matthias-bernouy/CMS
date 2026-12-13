import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import { ordinarySourceHostFixture } from "../../../../../../tests/integration/gateway/source-host/fixture";
import { rotateMountedSource } from "../../../../../../tests/integration/gateway/source-host/rotation";
import { LocalSourceReleases, InMemorySourceCatalogue, planSourcePublications } from "@bernouy/repository/sources";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { contentMongo } from "../../../../../../tests/integration/content/mongo";
import { ownerFixture } from "../../../../../features/repository/tests/repository-http/publicationFixtures";
import { repositoryFixture } from "../../provider-contracts/official/fixture";
import { instanceDatabaseName } from "../../../src/runtime/stores/storageRoots";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "Registry Content Source matches the selected native installation, invokes and reconnects against the real shared host",
    async () => {
        const mongo = await contentMongo();
        const root = await mkdtemp(join(tmpdir(), "ulvia-source-connect-"));
        const registry = await ownerFixture(root, "ulvia");
        const f = await ordinarySourceHostFixture(mongo.url, undefined, "fresh");
        try {
            const snapshot = await repositoryFixture();
            const remote = new LocalSourceReleases(root);
            for (const source of await planSourcePublications(new InMemorySourceCatalogue(), snapshot.sources)) {
                await remote.publish(source);
            }
            const request = (url: URL, init: RequestInit) => registry.application.handle(new Request(url, init));
            const client = new RemoteRepositoryClient("https://repository.example", registry.credential, { request });
            const content = snapshot.sources.find(({ release }) => release.sourceId === "ulvia/cms.content")!;
            const sourceId = content.release.sourceId;
            const version = content.release.version;
            const pulled = await client.pull({ kind: "source", publisherId: "ulvia", id: sourceId, version });
            expect(pulled.canonicalJson).toBe(content.canonicalJson);
            const source = { sourceId, version, digest: pulled.expectedDigest };
            const lease = await f.nativeHost().sourceGateway(f.instance);
            try {
                const gateway = lease.resource;
                const scope = gateway.scope;
                const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
                const [administrator] = await new MongoAdministratorGrantStore(db).list();
                const current = (await gateway.selections.get(scope))!;
                const selected = current.selections.find((pin) => pin.sourceId === sourceId)!;
                expect(selected).toMatchObject({ sourceId, version, digest: source.digest });
                const reference = { ...scope, sourceId, installationId: selected.installationId };
                const installed = (await gateway.installations.get(reference))!;
                expect(installed.installation.approval.source).toEqual(source);
                const invoke = async () =>
                    gateway.invoker.invoke({
                        ...scope,
                        sourceId,
                        capabilityId: "pages.list",
                        input: {},
                        actor: { kind: "administrator", subjectId: administrator! },
                    });
                expect((await invoke()).output).toMatchObject({ items: [] });
                const before = (await gateway.installations.get(reference))!;
                const report = before.observation!.report;
                for (const invalid of [
                    { ...report, source: { ...source, digest: "sha256:" + "0".repeat(64) } },
                    { ...report, source: { ...source, sourceId: "ulvia/cluster.logs" } },
                    { ...report, account: { ...report.account, id: "foreign" } },
                    { ...report, instanceId: "instance:foreign" },
                ]) {
                    await expect(
                        gateway.installations.recordObservation(reference, before.revision, invalid),
                    ).rejects.toThrow();
                }
                const refused = await fetch(f.origin + SOURCE_RUNTIME_REPORT_PATH, {
                    headers: { authorization: "Bearer wrong-instance-credential" },
                });
                expect(refused.status).toBe(401);
                await refused.body?.cancel();
                expect(await gateway.installations.get(reference)).toEqual(before);
                expect(await gateway.selections.get(scope)).toEqual(current);
                await rotateMountedSource({
                    gateway,
                    scope,
                    credentials: f.sourceCredentials,
                    origin: f.origin,
                    installed: before,
                });
                expect((await invoke()).output).toMatchObject({ items: [] });
                expect(await db.collection("cms_provider_installations").countDocuments()).toBe(0);
                expect(await db.collection("cms_contract_selections").countDocuments()).toBe(0);
            } finally {
                lease.release();
            }
        } finally {
            await f.close();
            await registry.application.close();
            await rm(root, { recursive: true, force: true });
            await mongo.close();
        }
    },
    120_000,
);

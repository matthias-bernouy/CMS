import { releaseMaintenancePlan } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/release";
import type { Db } from "mongodb";
import type { LoadedSystemArtifacts } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/artifacts";
import type {
    OfficialSourceStateSnapshot,
    OfficialSourceStateProposal,
} from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/interfaces";
import { sourceExecutionStores } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/forms/stores";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { proposeOfficialSourceState } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/proposal";
import { sourceTestTransport } from "../../../../packages/runtimes/ulvia-provider-server/tests/hosting/bootstrap/sources/transport";
import { MongoSourceInstanceReader } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/authentication/sources/registry";
import { hostingRuntimeFixture } from "../../../../packages/runtimes/ulvia-provider-server/tests/hosting/runtime-fixture";
import { ProviderInstanceHost } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/composition/ProviderInstanceHost";
import { ProviderExecutionSupport } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/execution/validation/support";
import { bundledBootstrapSources } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/bootstrap";
import { SystemBootstrap } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/execution/SystemBootstrap";
import { loadSystemArtifacts } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/artifacts";
import { officialSourceClusterPlan } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/cluster/plan";
import { applyOfficialSourceCluster } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/cluster/apply";
import { NOOP_LOGGER } from "@bernouy/logging";

export async function ordinarySourceHostFixture(
    mongoUrl: string,
    beforeMigration?: (context: {
        db: Db;
        sessionSecret: string;
        artifacts: LoadedSystemArtifacts;
        snapshot: OfficialSourceStateSnapshot;
        proposal: OfficialSourceStateProposal;
    }) => Promise<void>,
    mode: "migrate" | "fresh" = "migrate",
) {
    const wire = sourceTestTransport();
    const port = wire.port;
    const f = await hostingRuntimeFixture(mongoUrl, mode === "migrate");
    f.host.transport = wire.transport;
    let host: ProviderInstanceHost | undefined;
    let server: Awaited<ReturnType<typeof f.startProvider>> | undefined;
    const sourceRequests: string[] = [];
    try {
        const control = await f.hosting.initialize();
        await f.host.close();
        const bootstrap = bundledBootstrapSources();
        const options = {
            mongo: f.client,
            artifacts: await loadSystemArtifacts(bootstrap.providers),
            credentials: f.sourceCredentials,
            endpoint: f.env.ULVIA_PROVIDER_PUBLIC_URL,
            clock: () => new Date().toISOString(),
            // The sole fixture host is stopped; complete CLI cold-snapshot proof is exercised separately.
            assertMaintenance: async () => {},
        };
        if (beforeMigration) {
            const db = f.client.db(instanceDatabaseName(control.instance.storageKey));
            const stores = sourceExecutionStores(db);
            const snapshot: OfficialSourceStateSnapshot = {
                scope: { instanceId: control.instance.id, siteId: "default" },
                plan: control.instance.systemPlan!,
                installation: (await stores.installations.list("default"))[0]!,
                selected: (await stores.selections.get("default"))!,
            };
            const proposal = await proposeOfficialSourceState(
                snapshot,
                options.artifacts,
                options.endpoint,
                options.clock(),
            );
            const material = (await f.credentials.read(control.instance.id))!;
            await beforeMigration({
                db,
                snapshot,
                proposal,
                artifacts: options.artifacts,
                sessionSecret: material.sessionSecret,
            });
        }
        if (mode === "migrate") {
            const plan = await officialSourceClusterPlan(options);
            await applyOfficialSourceCluster(options, plan.digest);
        }
        const reopen = async () => {
            await server?.stop();
            await host?.close();
            host = new ProviderInstanceHost(
                f.env,
                f.credentials,
                new SystemBootstrap(bootstrap),
                NOOP_LOGGER,
                new ProviderExecutionSupport(),
                f.instances,
                bootstrap,
                {
                    credentials: f.sourceCredentials,
                    readInstance: (id) => new MongoSourceInstanceReader(f.client.db()).current(id),
                    network: {
                        allowPrivateAddresses: true,
                        sendPinned: (pinned) => {
                            if (sourceRequests.length >= 1024) {
                                throw new Error("Source fixture request bound exceeded");
                            }
                            sourceRequests.push(pinned.url.pathname);
                            return fetch(new URL(pinned.url.pathname + pinned.url.search, wire.origin), {
                                method: pinned.method,
                                headers: pinned.headers,
                                body: pinned.body,
                                signal: pinned.signal,
                                redirect: "manual",
                            });
                        },
                    },
                    build: { version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
                },
            );
            host.transport = wire.transport;
            host.hosting = f.hosting.services;
            host.monitoring = f.host.monitoring;
            server = await f.startProvider(port, host);
        };
        wire.release();
        await reopen();
        return {
            ...f,
            instance: control.instance,
            origin: wire.origin,
            sourceRequests,
            nativeHost: () => host!,
            maintenancePlan: () =>
                releaseMaintenancePlan(f.client, options.artifacts, bootstrap, options.endpoint, f.env.CMS_FILES_DIR),
            reopen,
            close: async () => {
                await server?.stop();
                await host?.close();
                await f.close();
            },
        };
    } catch (error) {
        wire.release();
        await server?.stop();
        await host?.close();
        await f.close();
        throw error;
    }
}

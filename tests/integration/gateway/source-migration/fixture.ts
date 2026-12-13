import type { MongoClient } from "mongodb";
import { sourceMigrationFixture } from "../../../../packages/runtimes/ulvia-provider-server/tests/provider-contracts/native/bootstrap/migrations/sources/fixture";
import {
    releaseMaintenancePlan,
    applyReleaseMaintenance,
} from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/release";
import { sourceExecutionStores } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/forms/stores";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { credentialCrypto } from "../source-http/credentials/fixture";
import { proposeOfficialSourceState } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/proposal";
import type { OfficialSourceStateSnapshot } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/interfaces";

export async function nativeMigrationFixtures(client: MongoClient) {
    const sites: Awaited<ReturnType<typeof sourceMigrationFixture>>[] = [];
    try {
        for (let index = 0; index < 5; index++) {
            sites.push(await sourceMigrationFixture(client, index));
        }
        const first = sites[0]!;
        const review = await releaseMaintenancePlan(client, first.artifacts, first.bootstrap, first.endpoint);
        await applyReleaseMaintenance(client, first.artifacts, first.bootstrap, first.endpoint, review.digest, {
            forms: async () => {},
            system: async () => {},
        });
        const fixtures = [];
        for (const site of sites) {
            const instance = (await site.registry.get(site.instance.id))!;
            const readSnapshot = async (): Promise<OfficialSourceStateSnapshot> => {
                const stores = sourceExecutionStores(site.db);
                return {
                    scope: { instanceId: instance.id, siteId: "default" },
                    plan: instance.systemPlan!,
                    installation: (await stores.installations.list("default"))[0]!,
                    selected: (await stores.selections.get("default"))!,
                };
            };
            const proposal = await proposeOfficialSourceState(
                await readSnapshot(),
                site.artifacts,
                site.endpoint,
                new Date().toISOString(),
            );
            let stopped = true;
            let timestamp = Date.now();
            const clock = () => new Date(timestamp).toISOString();
            const credentials = async () => {
                const store = new MongoSourceCredentialStore(site.db, credentialCrypto(site.db), clock);
                await store.init();
                return store;
            };
            fixtures.push({
                site,
                proposal,
                readSnapshot,
                clock,
                credentials,
                later: () => {
                    timestamp += 60_000;
                },
                setStopped: (value: boolean) => {
                    stopped = value;
                },
                assertMaintenance: async () => {
                    if (!stopped) {
                        throw new Error("TEST_WRITERS_ACTIVE");
                    }
                },
            });
        }
        return {
            fixtures,
            close: async () => {
                for (const site of sites) {
                    await site.close();
                }
            },
        };
    } catch (error) {
        for (const site of sites) {
            await site.close();
        }
        throw error;
    }
}

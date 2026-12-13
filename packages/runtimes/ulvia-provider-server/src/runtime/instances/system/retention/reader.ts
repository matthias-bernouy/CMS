import type { ProviderExecutionSupport } from "../execution/validation/support";
import type { MongoClient } from "mongodb";
import type { ProviderInstanceRecord } from "@bernouy/ulvia-provider";
import type { RetentionReader } from "./interfaces";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { MongoSiteUpgradeStorage } from "@bernouy/repository/upgrades/mongo";
import { instanceDatabaseName } from "../../../stores/storageRoots";
import { assertSystemSources, installedSourcePlan } from "../execution/sources/installed";
import { nativeSourceReaders } from "../../../gateway/native/sources/stores";

/** Read-only, including before the first listener opens. Do not initialize a tenant while scanning. */
export function managedReleaseReader(
    mongo: MongoClient,
    support: ProviderExecutionSupport,
    endpoint: string,
): RetentionReader {
    const database = (instance: ProviderInstanceRecord) => mongo.db(instanceDatabaseName(instance.storageKey));
    return {
        assertPlan: (instance, plan) =>
            assertSystemSources(plan, new MongoSourceCatalogue(database(instance)), support),
        async required(instance, targetNotAdmitted) {
            const db = database(instance);
            const scope = { instanceId: instance.id, siteId: "default" };
            const readers = nativeSourceReaders(db, scope, () => new Date().toISOString());
            const active = await new MongoSiteUpgradeStorage(db).getActive(scope.siteId);
            if (active?.kind === "contracts") {
                throw new Error("Complete the predecessor selection transition before Source migration");
            }
            if (instance.status === "upgrading" && instance.systemPlan && !targetNotAdmitted) {
                await assertSystemSources(instance.systemPlan, readers.sources, support);
            }
            if (instance.status !== "ready" && instance.status !== "disabled") {
                return [];
            }
            const plan = await installedSourcePlan(instance, readers, support, endpoint);
            return plan.contracts.map((pin) => ({ ...pin, location: `instance:${instance.id}/implementation` }));
        },
    };
}

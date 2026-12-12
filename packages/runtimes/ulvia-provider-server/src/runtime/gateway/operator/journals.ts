import { MongoClusterJournalReader } from "@bernouy/observability/mongo";
import { ClusterSourceError } from "@bernouy/observability/cluster";
import type { ClusterJournalDirectory } from "@bernouy/observability/cluster";
import type { ProviderInstanceRegistry } from "@bernouy/ulvia-provider";
import type { MongoClient } from "mongodb";
import { instanceDatabaseName } from "../../stores/storageRoots";
import { ProviderExecutionSupport } from "../../instances/system/execution/validation/support";

export function clusterJournalDirectory(
    mongo: Pick<MongoClient, "db">,
    instances: Pick<ProviderInstanceRegistry, "get">,
): ClusterJournalDirectory {
    // Both reviewed releases use the same journal storage format. This grants no tenant execution support.
    const supported = new Set([
        "1.0.0\0sha256:113758c81e4cdc774bba95c8f136a3a9650be5b6d59412ef51383bd15dd2de45",
        ...new ProviderExecutionSupport().releases
            .filter(({ contractId, version }) => contractId === "ulvia/cms.observability" && version === "2.0.0")
            .map(({ version, digest }) => `${version}\0${digest}`),
    ]);
    return {
        open: async (id) => {
            const instance = await instances.get(id);
            if (!instance) {
                throw new ClusterSourceError("unavailable");
            }
            const release = instance.systemPlan?.contracts.find(
                ({ contractId }) => contractId === "ulvia/cms.observability",
            );
            if (!release || !supported.has(`${release.version}\0${release.digest}`)) {
                throw new ClusterSourceError("unsupported");
            }
            return new MongoClusterJournalReader(mongo.db(instanceDatabaseName(instance.storageKey)), id);
        },
    };
}

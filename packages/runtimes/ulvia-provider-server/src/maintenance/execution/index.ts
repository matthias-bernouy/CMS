import { MongoClient } from "mongodb";
import { ResourceQuotas } from "@bernouy/resource-quotas";
import type { QuotaAllocation, QuotaPolicy, QuotaStore } from "@bernouy/resource-quotas";
import { MemoryQuotaStore } from "@bernouy/resource-quotas/memory";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import { MongoProviderInstanceRegistry } from "../../runtime/instances/MongoProviderInstanceRegistry";
import { instanceDatabaseName } from "../../runtime/stores/storageRoots";
import { isAbsolute } from "node:path";
/** Local operator entry point; no tenant capability can select the database, allocation or principal. */
const file = Bun.argv[2];
if (!file || !isAbsolute(file)) {
    throw new Error("An absolute operator allocation file is required");
}
const source = Bun.file(file);
if (source.size > 32768) {
    throw new Error("Operator allocation file too large");
}
const input = (await source.json()) as {
    format: string;
    mongoUrl: string;
    instanceId: string;
    origin: string;
    allocation: QuotaAllocation;
    policy?: QuotaPolicy;
    expectedAllocationRevision?: number;
    expectedPolicyRevision?: number;
};
if (
    !["execution-allocation/v1", "execution-allocation-update/v1"].includes(input.format) ||
    Object.keys(input).some(
        (key) =>
            !(
                input.format === "execution-allocation-update/v1"
                    ? [
                          "format",
                          "mongoUrl",
                          "instanceId",
                          "origin",
                          "allocation",
                          "policy",
                          "expectedAllocationRevision",
                          "expectedPolicyRevision",
                      ]
                    : ["format", "mongoUrl", "instanceId", "origin", "allocation"]
            ).includes(key),
    )
) {
    throw new Error("Invalid operator allocation format");
}
const mongo = new MongoClient(input.mongoUrl);
await mongo.connect();
try {
    const instance = await new MongoProviderInstanceRegistry(mongo.db()).get(input.instanceId);
    if (instance?.status !== "ready" || instance.cmsUrl !== input.origin) {
        throw new Error("Allocation target is not the expected ready instance");
    }
    const db = mongo.db(instanceDatabaseName(instance.storageKey));
    const store = new MongoQuotaStore(db);
    const compose = (target: QuotaStore) =>
        new ResourceQuotas({
            instanceId: instance.id,
            store: target,
            now: Date.now,
            authority: {
                administration: async () => {},
                policy: async () => {
                    if (input.format !== "execution-allocation-update/v1") {
                        throw new Error("Not a policy entry point");
                    }
                },
                source: async () => {
                    throw new Error("Not a reservation entry point");
                },
                settlement: async () => {
                    throw new Error("Not a settlement entry point");
                },
                usage: async () => {},
            },
        });
    const quotas = compose(store);
    if (input.format === "execution-allocation-update/v1") {
        if (
            !input.policy ||
            !Number.isSafeInteger(input.expectedAllocationRevision) ||
            !Number.isSafeInteger(input.expectedPolicyRevision)
        ) {
            throw new Error("Explicit allocation and policy revisions are required");
        }
        const current = await store.get(instance.id);
        if (!current) {
            throw new Error("An existing explicit allocation is required");
        }
        const rehearsal = new MemoryQuotaStore();
        await rehearsal.insert(current);
        const planned = compose(rehearsal);
        await planned.updateAllocation(input.allocation, input.expectedAllocationRevision!);
        await planned.updatePolicy(input.policy, input.expectedPolicyRevision!);
        await quotas.updateAllocation(input.allocation, input.expectedAllocationRevision!);
        await quotas.updatePolicy(input.policy, input.expectedPolicyRevision!);
        process.stdout.write("Explicit allocation and policy updated; usage and reservations preserved\n");
    } else if (await store.get(instance.id)) {
        process.stdout.write("Existing explicit allocation preserved\n");
    } else {
        for (const name of [
            "agent_conversations",
            "system_jobs",
            "sandbox_environments",
            "browser_sessions",
            "browser_captures",
            "llm_media",
        ]) {
            if (await db.collection(name).countDocuments({}, { limit: 1 })) {
                throw new Error("Fresh execution state is required for initial allocation");
            }
        }
        await quotas.initialize(input.allocation, {
            revision: 1,
            enabled: true,
            limits: { ...input.allocation.limits },
        });
        process.stdout.write("Explicit instance resource allocation initialized\n");
    }
} finally {
    await mongo.close();
}

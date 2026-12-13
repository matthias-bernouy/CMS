import { z } from "@bernouy/ulvia-sdk";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { MongoClient } from "mongodb";
import { ResourceQuotas } from "@bernouy/resource-quotas";
import type { QuotaAllocation, QuotaPolicy } from "@bernouy/resource-quotas";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import { MongoProviderInstanceRegistry } from "../../runtime/instances/MongoProviderInstanceRegistry";
import { instanceDatabaseName } from "../../runtime/stores/storageRoots";
import { readPrivateWorkspaceFile } from "../../runtime/instances/composition/execution/accounting/workspaces/configuration";
const file = Bun.argv[2];
if (!file?.startsWith("/")) {
    throw new Error("An absolute private operator update file is required");
}
const input = z
    .strictObject({
        format: z.literal("execution-allocation-update/v1"),
        mongoUrl: z.string().max(2048),
        instanceId: z.string().min(1).max(200),
        origin: z.url().max(2048),
        expectedAllocationRevision: z.int().min(1),
        expectedPolicyRevision: z.int().min(1),
        allocation: z.unknown(),
        policy: z.unknown(),
    })
    .parse(await (await readPrivateWorkspaceFile(file, 32768)).json());
const mongo = new MongoClient(input.mongoUrl);
await mongo.connect();
try {
    const instance = await new MongoProviderInstanceRegistry(mongo.db()).get(input.instanceId);
    if (instance?.status !== "ready" || instance.cmsUrl !== input.origin) {
        throw new Error("Expected ready instance origin required");
    }
    const store = new MongoQuotaStore(mongo.db(instanceDatabaseName(instance.storageKey)));
    const previous = await store.get(instance.id);
    if (!previous) {
        throw new Error("An existing explicit allocation is required");
    }
    const quotas = new ResourceQuotas({
        instanceId: instance.id,
        store,
        now: Date.now,
        authority: {
            administration: async () => {},
            policy: async () => {},
            usage: async () => {},
            source: async () => {
                throw new Error("Not a reservation entry point");
            },
            settlement: async () => {
                throw new Error("Not a settlement entry point");
            },
        },
    });
    const same = (left: unknown, right: unknown) => canonicalizeIJson(left) === canonicalizeIJson(right);
    if (!same(previous.allocation, input.allocation)) {
        await quotas.updateAllocation(input.allocation as QuotaAllocation, input.expectedAllocationRevision);
    }
    // A crash between these two explicit CAS changes leaves the prior narrower instance policy in force.
    const current = await store.get(instance.id);
    if (!current) {
        throw new Error("Allocation disappeared");
    }
    if (!same(current.policy, input.policy)) {
        await quotas.updatePolicy(input.policy as QuotaPolicy, input.expectedPolicyRevision);
    }
    const result = await store.get(instance.id);
    process.stdout.write(
        JSON.stringify({
            instanceId: instance.id,
            allocationRevision: result!.allocation.revision,
            policyRevision: result!.policy.revision,
        }) + "\n",
    );
} finally {
    await mongo.close();
}

import { ResourceQuotas, resourceNames } from "@bernouy/resource-quotas";
import { MemoryQuotaStore } from "@bernouy/resource-quotas/memory";
import type { QuotaAllocation, QuotaPolicy, ResourceVector, QuotaOwner, QuotaStore } from "@bernouy/resource-quotas";
export const owner: QuotaOwner = { instanceId: "instance-a", installationId: "provider-a" };
export const limits = Object.fromEntries(resourceNames.map((name) => [name, 1000])) as ResourceVector;
export const allocation: QuotaAllocation = {
    revision: 1,
    enabled: true,
    limits: { ...limits, "sandbox.active": 2, "sandbox.memoryBytes": 1024 },
    currency: "USD",
    maxReservations: 32,
    retainedPeriods: 2,
    period: "utc-calendar-month",
};
export const policy: QuotaPolicy = { revision: 1, enabled: true, limits: { ...allocation.limits } };
export function fixture(store: QuotaStore = new MemoryQuotaStore()) {
    let now = Date.UTC(2026, 0, 15);
    let sourceAllowed = true,
        adminAllowed = true,
        policyAllowed = true,
        settlementAllowed = true;
    const authority = {
        async source() {
            if (!sourceAllowed) {
                throw new Error("Source revoked");
            }
        },
        async administration() {
            if (!adminAllowed) {
                throw new Error("Control administrator required");
            }
        },
        async policy() {
            if (!policyAllowed) {
                throw new Error("Instance administrator required");
            }
        },
        async usage() {},
        async settlement() {
            if (!settlementAllowed) {
                throw new Error("Worker termination is not confirmed");
            }
        },
    };
    const options = { instanceId: owner.instanceId, store, authority, now: () => now };
    const quotas = new ResourceQuotas(options);
    return {
        quotas,
        store,
        options,
        initialize: () => quotas.initialize(structuredClone(allocation), structuredClone(policy)),
        request: (
            id: string,
            amounts: Partial<ResourceVector> = { "sandbox.active": 1, "sandbox.memoryBytes": 512 },
        ) => ({ id, owner: { ...owner }, jobId: `job-${id}`, epoch: 1, deadline: Date.UTC(2027, 0, 1), amounts }),
        now: (value: number) => {
            now = value;
        },
        revoke: () => {
            sourceAllowed = false;
        },
        denyAdmin: () => {
            adminAllowed = false;
        },
        denyPolicy: () => {
            policyAllowed = false;
        },
        unconfirmed: () => {
            settlementAllowed = false;
        },
    };
}

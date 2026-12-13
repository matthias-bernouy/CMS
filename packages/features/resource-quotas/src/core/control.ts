import type { QuotaLedger, QuotaAllocation, QuotaPolicy, QuotaOptions } from "resource-quotas/interfaces/quotas";
import { amounts, monthAt, QuotaError } from "./values";
import { resourceNames } from "./resources";
function validatePolicy(policy: QuotaPolicy, allocation: QuotaAllocation): void {
    if (
        resourceNames.some((name) => {
            const host = allocation.limits[name],
                local = policy.limits[name];
            return host !== null && (local === null || local > host);
        })
    ) {
        throw new QuotaError("INVALID_INPUT", "Instance policy exceeds its operator allocation");
    }
}
export function initialLedger(options: QuotaOptions, allocation: QuotaAllocation, policy: QuotaPolicy): QuotaLedger {
    if (allocation.revision !== 1 || policy.revision !== 1) {
        throw new QuotaError("INVALID_INPUT", "Initial quota revisions must be one");
    }
    validatePolicy(policy, allocation);
    const period = monthAt(options.now());
    return {
        format: "resource-ledger/v1",
        instanceId: options.instanceId,
        revision: 1,
        allocation,
        policy,
        lastPeriod: period,
        periods: [{ key: period, used: amounts({}) }],
        reservations: [],
    };
}
export function changeAllocation(ledger: QuotaLedger, policy: QuotaAllocation, expected: number): QuotaAllocation {
    if (ledger.allocation.revision !== expected || policy.revision !== expected + 1) {
        throw new QuotaError("REVISION_CONFLICT", "Allocation revision changed");
    }
    if (policy.currency !== ledger.allocation.currency) {
        throw new QuotaError("INVALID_INPUT", "Quota currency cannot change");
    }
    ledger.allocation = structuredClone(policy);
    return structuredClone(policy);
}
export function changePolicy(ledger: QuotaLedger, policy: QuotaPolicy, expected: number): QuotaPolicy {
    if (ledger.policy.revision !== expected || policy.revision !== expected + 1) {
        throw new QuotaError("REVISION_CONFLICT", "Instance policy revision changed");
    }
    validatePolicy(policy, ledger.allocation);
    ledger.policy = structuredClone(policy);
    return structuredClone(policy);
}

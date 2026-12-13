import type {
    QuotaLedger,
    ResourceVector,
    QuotaOwner,
    QuotaReservation,
    ResourceLimits,
} from "resource-quotas/interfaces/quotas";
import { amounts, add, sameOwner, monthAt, QuotaError, minimumLimit } from "../values";
import { periodResources, resourceNames } from "../resources";
export function ownedReservation(ledger: QuotaLedger, owner: QuotaOwner, id: string): QuotaReservation | undefined {
    return ledger.reservations.find((item) => item.id === id && sameOwner(item.owner, owner));
}
export function settle(
    ledger: QuotaLedger,
    owner: QuotaOwner,
    id: string,
    usage: ResourceVector,
    currency?: string,
): boolean {
    const reservation = ownedReservation(ledger, owner, id);
    if (!reservation) {
        return false;
    }
    if (usage["llm.costMicrounits"] > 0 && currency !== ledger.allocation.currency) {
        throw new QuotaError("INVALID_INPUT", "Mixed quota currencies are not supported");
    }
    const period = ledger.periods.find((item) => item.key === reservation.period)!;
    for (const resource of resourceNames) {
        if (periodResources.has(resource)) {
            period.used[resource] = add(period.used[resource], usage[resource]);
        }
    }
    ledger.reservations = ledger.reservations.filter((item) => item !== reservation);
    return true;
}
export function usage(ledger: QuotaLedger, now: number) {
    const key = monthAt(now);
    if (key < ledger.lastPeriod) {
        throw new QuotaError("CLOCK_REGRESSION", "Accounting clock moved before the active period");
    }
    const period = ledger.periods.find((item) => item.key === key);
    return {
        instanceId: ledger.instanceId,
        allocation: structuredClone(ledger.allocation),
        policy: structuredClone(ledger.policy),
        effectiveLimits: Object.fromEntries(
            resourceNames.map((name) => [
                name,
                minimumLimit(ledger.allocation.limits[name], ledger.policy.limits[name]),
            ]),
        ) as ResourceLimits,
        period: key,
        measuredAt: now,
        settled: period?.used ?? amounts({}),
        reserved: amounts(
            Object.fromEntries(
                resourceNames.map((name) => [
                    name,
                    ledger.reservations
                        .filter((item) => !periodResources.has(name) || item.period === key)
                        .reduce((sum, item) => add(sum, item.amounts[name]), 0),
                ]),
            ),
        ),
        unresolved: ledger.reservations.some((item) => item.state === "unknown"),
    };
}

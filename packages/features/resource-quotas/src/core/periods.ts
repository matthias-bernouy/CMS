import type { QuotaLedger, QuotaPeriod } from "resource-quotas/interfaces/quotas";
import { amounts, monthAt, QuotaError } from "./values";
export function currentPeriod(ledger: QuotaLedger, now: number): QuotaPeriod {
    const key = monthAt(now);
    if (key < ledger.lastPeriod) {
        throw new QuotaError("CLOCK_REGRESSION", "Accounting clock moved before the active period");
    }
    let period = ledger.periods.find((item) => item.key === key);
    if (!period) {
        period = { key, used: amounts({}) };
        ledger.periods.push(period);
        ledger.lastPeriod = key;
        const protectedKeys = new Set(ledger.reservations.map((item) => item.period));
        const newest = new Set(
            ledger.periods
                .map((item) => item.key)
                .sort()
                .slice(-ledger.allocation.retainedPeriods),
        );
        ledger.periods = ledger.periods.filter((item) => protectedKeys.has(item.key) || newest.has(item.key));
        if (ledger.periods.length > 32) {
            throw new QuotaError("QUOTA_EXCEEDED", "Unresolved accounting periods require reconciliation");
        }
    }
    return period;
}

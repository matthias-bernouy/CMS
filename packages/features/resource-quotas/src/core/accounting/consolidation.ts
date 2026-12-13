import type { QuotaLedger, QuotaOwner } from "../../interfaces/quotas";
import { ownedReservation } from "./settlement";
import { resourceNames, periodResources } from "../resources";
import { add, digest, QuotaError } from "../values";
/** Combine known retained occupancy without releasing bytes, consuming usage or admitting additional capacity. */
export function consolidate(ledger: QuotaLedger, owner: QuotaOwner, ids: readonly string[], targetId: string) {
    const sources = ids.map((id) => ownedReservation(ledger, owner, id)).filter((value) => value !== undefined);
    if (!sources.length) {
        return false;
    }
    const target = ownedReservation(ledger, owner, targetId),
        all = target ? [...sources, target] : sources;
    if (
        all.some(
            (entry) =>
                entry.state !== "reserved" ||
                resourceNames.some((name) => periodResources.has(name) && entry.amounts[name] !== 0),
        )
    ) {
        throw new QuotaError("INVALID_INPUT", "Only known retained occupancy can be consolidated");
    }
    const value = {
        ...(target ?? sources[0]!),
        id: targetId,
        jobId: targetId,
        period: ledger.lastPeriod,
        amounts: { ...sources[0]!.amounts },
    };
    for (const name of resourceNames) {
        value.amounts[name] = all.reduce((total, entry) => add(total, entry.amounts[name]), 0);
    }
    value.requestDigest = digest({ ...value, currency: value.currency ?? undefined }, value.amounts);
    ledger.reservations = ledger.reservations.filter((entry) => !all.includes(entry));
    ledger.reservations.push(value);
    return true;
}

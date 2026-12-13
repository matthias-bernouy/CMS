import type { QuotaLedger, QuotaOwner, ResourceVector } from "resource-quotas/interfaces/quotas";
import { ownedReservation, settle } from "./settlement";
import { amounts, digest, QuotaError } from "../values";
import { periodResources, resourceNames } from "../resources";
/** Transfer already admitted storage while releasing compute and charging metered work in the same CAS. */
export function settleRetaining(
    ledger: QuotaLedger,
    owner: QuotaOwner,
    id: string,
    consumed: ResourceVector,
    retained: ResourceVector,
    currency?: string,
): boolean {
    const entry = ownedReservation(ledger, owner, id);
    if (!entry) {
        return false;
    }
    if (
        id.length > 180 ||
        resourceNames.some(
            (name) => retained[name] > entry.amounts[name] || (periodResources.has(name) && retained[name] > 0),
        )
    ) {
        throw new QuotaError("INVALID_INPUT", "Retention must be a non-growing subset of admitted occupancy");
    }
    const next = { ...entry, id: `${id}:retained`, amounts: amounts(retained), state: "reserved" as const };
    if (ownedReservation(ledger, owner, next.id)) {
        throw new QuotaError("RESERVATION_CONFLICT", "Retention already exists");
    }
    next.requestDigest = digest({ ...next, currency: next.currency ?? undefined }, next.amounts);
    settle(ledger, owner, id, consumed, currency);
    if (Object.values(retained).some(Boolean)) {
        ledger.reservations.push(next);
    }
    return true;
}

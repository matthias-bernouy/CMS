import type { QuotaLedger, ReservationRequest, QuotaReservation } from "resource-quotas/interfaces/quotas";
import { amounts, add, digest, sameOwner, QuotaError, minimumLimit } from "./values";
import { currentPeriod } from "./periods";
import { periodResources, resourceNames } from "./resources";
export function prepareReservation(request: ReservationRequest, now: number) {
    if (
        !request ||
        typeof request !== "object" ||
        Object.keys(request).some(
            (key) => !["id", "owner", "jobId", "epoch", "deadline", "amounts", "currency"].includes(key),
        )
    ) {
        throw new QuotaError("INVALID_INPUT", "Invalid reservation fields");
    }
    request = structuredClone(request);
    const value = amounts(request.amounts);
    if (
        typeof request.id !== "string" ||
        !request.id ||
        request.id.length > 200 ||
        typeof request.jobId !== "string" ||
        !request.jobId ||
        request.jobId.length > 200 ||
        !Number.isSafeInteger(request.epoch) ||
        request.epoch < 1 ||
        !Number.isSafeInteger(request.deadline) ||
        request.deadline > 253402300799999 ||
        !Object.values(value).some(Boolean) ||
        (request.currency !== undefined &&
            (typeof request.currency !== "string" || !/^[A-Z]{3}$/u.test(request.currency)))
    ) {
        throw new QuotaError("INVALID_INPUT", "Invalid resource reservation");
    }
    if (request.deadline <= now) {
        throw new QuotaError("EXPIRED", "Reservation admission deadline expired");
    }
    return { request, value, requestDigest: digest(request, value) };
}
export function admit(
    ledger: QuotaLedger,
    prepared: ReturnType<typeof prepareReservation>,
    now: number,
): QuotaReservation {
    const { request, value, requestDigest } = prepared;
    if (request.deadline <= now) {
        throw new QuotaError("EXPIRED", "Reservation admission deadline expired");
    }
    if (!ledger.allocation.enabled || !ledger.policy.enabled) {
        throw new QuotaError("ALLOCATION_DISABLED", "Resource admission is disabled");
    }
    if (request.currency !== undefined && request.currency !== ledger.allocation.currency) {
        throw new QuotaError("INVALID_INPUT", "Mixed quota currencies are not supported");
    }
    if (value["llm.costMicrounits"] > 0 && !request.currency) {
        throw new QuotaError("INVALID_INPUT", "Monetary reservation needs an explicit currency");
    }
    const previous = ledger.reservations.find((item) => item.id === request.id && sameOwner(item.owner, request.owner));
    if (previous) {
        if (previous.requestDigest !== requestDigest) {
            throw new QuotaError("RESERVATION_CONFLICT", "Reservation intent changed");
        }
        return structuredClone(previous);
    }
    const period = currentPeriod(ledger, now);
    if (ledger.reservations.length >= ledger.allocation.maxReservations) {
        throw new QuotaError("QUOTA_EXCEEDED", "Reservation count exceeded");
    }
    for (const resource of resourceNames) {
        if (!value[resource]) {
            continue;
        }
        const held = ledger.reservations
            .filter((item) => !periodResources.has(resource) || item.period === period.key)
            .reduce((sum, item) => add(sum, item.amounts[resource]), 0);
        const used = periodResources.has(resource) ? period.used[resource] : 0;
        const ceiling = minimumLimit(ledger.allocation.limits[resource], ledger.policy.limits[resource]);
        if (ceiling !== null && add(add(held, used), value[resource]) > ceiling) {
            throw new QuotaError("QUOTA_EXCEEDED", "Instance resource allocation exceeded");
        }
    }
    const reservation: QuotaReservation = {
        id: request.id,
        owner: request.owner,
        jobId: request.jobId,
        epoch: request.epoch,
        deadline: request.deadline,
        period: period.key,
        amounts: value,
        requestDigest,
        currency: request.currency ?? null,
        allocationRevision: ledger.allocation.revision,
        policyRevision: ledger.policy.revision,
        state: "reserved",
    };
    ledger.reservations.push(reservation);
    return structuredClone(reservation);
}

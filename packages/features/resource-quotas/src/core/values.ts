import { createHash } from "node:crypto";
import type { ResourceVector, ResourceName, QuotaOwner, ReservationRequest } from "resource-quotas/interfaces/quotas";
import { resourceNames, periodResources } from "./resources";
export class QuotaError extends Error {
    constructor(
        readonly code:
            | "NOT_FOUND"
            | "INVALID_INPUT"
            | "ALLOCATION_DISABLED"
            | "QUOTA_EXCEEDED"
            | "REVISION_CONFLICT"
            | "RESERVATION_CONFLICT"
            | "CLOCK_REGRESSION"
            | "BUSY"
            | "EXPIRED",
        message: string,
    ) {
        super(message);
    }
}
export function amounts(value: Partial<ResourceVector>, settlement = false): ResourceVector {
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.entries(value).some(
            ([name, amount]) =>
                !resourceNames.includes(name as ResourceName) ||
                !Number.isSafeInteger(amount) ||
                Number(amount) < 0 ||
                (settlement && !periodResources.has(name) && amount !== 0),
        )
    ) {
        throw new QuotaError("INVALID_INPUT", "Invalid quota dimensions");
    }
    return Object.fromEntries(
        resourceNames.map((name) => [name, Object.hasOwn(value, name) ? value[name]! : 0]),
    ) as ResourceVector;
}
export function monthAt(now: number): string {
    if (!Number.isSafeInteger(now) || now < 0 || now > 253402300799999) {
        throw new QuotaError("INVALID_INPUT", "Invalid accounting clock");
    }
    return new Date(now).toISOString().slice(0, 7);
}
export function sameOwner(a: QuotaOwner, b: QuotaOwner): boolean {
    return a.instanceId === b.instanceId && a.installationId === b.installationId;
}
export function digest(request: ReservationRequest, value: ResourceVector): string {
    return createHash("sha256")
        .update(
            JSON.stringify([
                request.owner.instanceId,
                request.owner.installationId,
                request.jobId,
                request.epoch,
                request.deadline,
                ...resourceNames.map((name) => value[name]),
                request.currency ?? null,
            ]),
        )
        .digest("hex");
}
export function add(a: number, b: number): number {
    const value = a + b;
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new QuotaError("QUOTA_EXCEEDED", "Quota accounting overflow");
    }
    return value;
}

/** Null explicitly disables a ceiling; zero still refuses resource admission. */
export function minimumLimit(host: number | null, policy: number | null): number | null {
    if (host === null) {
        return policy;
    }
    return policy === null ? host : Math.min(host, policy);
}

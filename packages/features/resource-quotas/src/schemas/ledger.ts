import { digest } from "resource-quotas/core/values";
import { periodResources } from "resource-quotas/core/resources";
import { z } from "zod";
import { resourceNames } from "resource-quotas/core/resources";
import type { ResourceName, QuotaLedger, QuotaAllocation, QuotaPolicy } from "resource-quotas/interfaces/quotas";
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const id = z.string().min(1).max(200);
const vector = z.strictObject(
    Object.fromEntries(resourceNames.map((name) => [name, integer])) as Record<ResourceName, typeof integer>,
);
const limit = integer.nullable();
const limits = z.strictObject(
    Object.fromEntries(resourceNames.map((name) => [name, limit])) as Record<ResourceName, typeof limit>,
);
const allocationSchema = z.strictObject({
    revision: integer.min(1),
    enabled: z.boolean(),
    limits,
    currency: z.string().regex(/^[A-Z]{3}$/u),
    maxReservations: integer.min(1).max(1024),
    retainedPeriods: integer.min(1).max(24),
    period: z.literal("utc-calendar-month"),
});
const policySchema = z.strictObject({ revision: integer.min(1), enabled: z.boolean(), limits });
export const ownerSchema = z.strictObject({ instanceId: id, installationId: id });
const month = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/u);
const reservation = z.strictObject({
    id,
    owner: ownerSchema,
    jobId: id,
    epoch: integer.min(1),
    deadline: integer,
    period: month,
    amounts: vector,
    currency: z
        .string()
        .regex(/^[A-Z]{3}$/u)
        .nullable(),
    allocationRevision: integer.min(1),
    policyRevision: integer.min(1),
    requestDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    state: z.enum(["reserved", "unknown"]),
});
const ledgerSchema = z.strictObject({
    format: z.literal("resource-ledger/v1"),
    instanceId: id,
    revision: integer.min(1),
    allocation: allocationSchema,
    policy: policySchema,
    periods: z
        .array(z.strictObject({ key: month, used: vector }))
        .min(1)
        .max(32),
    reservations: z.array(reservation).max(1024),
    lastPeriod: month,
});
export function parseLedger(value: unknown): QuotaLedger {
    const ledger = ledgerSchema.parse(value);
    if (
        new TextEncoder().encode(JSON.stringify(ledger)).byteLength > 2 * 1024 * 1024 ||
        !ledger.periods.some((period) => period.key === ledger.lastPeriod) ||
        ledger.periods.some(
            (period) =>
                period.key > ledger.lastPeriod ||
                resourceNames.some((name) => !periodResources.has(name) && period.used[name] !== 0),
        ) ||
        new Set(ledger.periods.map((period) => period.key)).size !== ledger.periods.length ||
        new Set(ledger.reservations.map((item) => JSON.stringify([item.owner.installationId, item.id]))).size !==
            ledger.reservations.length ||
        ledger.reservations.some(
            (item) =>
                item.owner.instanceId !== ledger.instanceId ||
                !ledger.periods.some((period) => period.key === item.period) ||
                item.allocationRevision > ledger.allocation.revision ||
                item.policyRevision > ledger.policy.revision ||
                (item.amounts["llm.costMicrounits"] > 0 && item.currency !== ledger.allocation.currency),
        )
    ) {
        throw new Error("Invalid quota ledger state");
    }
    for (const entry of ledger.reservations) {
        if (
            !Object.values(entry.amounts).some(Boolean) ||
            entry.requestDigest !== digest({ ...entry, currency: entry.currency ?? undefined }, entry.amounts)
        ) {
            throw new Error("Invalid quota reservation identity");
        }
    }
    return ledger;
}
export function parseAllocation(value: unknown): QuotaAllocation {
    return allocationSchema.parse(value);
}

export function parsePolicy(value: unknown): QuotaPolicy {
    return policySchema.parse(value);
}

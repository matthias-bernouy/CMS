import { z, contractString } from "@bernouy/ulvia-sdk";
const sourceId = contractString({ minLength: 1, maxLength: 193 });
const identifier = contractString({ minLength: 1, maxLength: 256 });
const digest = contractString({ minLength: 71, maxLength: 71 });
const sourceReference = z.strictObject({
    sourceId,
    version: contractString({ minLength: 1, maxLength: 64 }),
    digest,
});
export const sourceInstallationIdentity = z.strictObject({ sourceId, installationId: identifier });
const sourceStatus = contractString({ enum: ["enabled", "disabled", "revoked"], maxLength: 8 });
export const sourceInstallation = sourceReference.extend({
    installationId: identifier,
    authorityId: sourceId,
    accountId: identifier,
    runtimeInstanceId: identifier,
    endpoint: contractString({ minLength: 1, maxLength: 2048 }),
    status: sourceStatus,
    revision: z.int().min(1),
    observedAt: contractString({ format: "date-time", maxLength: 32 }).optional(),
    reportedStatus: contractString({ enum: ["ready", "setup-required", "unavailable"], maxLength: 14 }).optional(),
});
export const sourcePageInput = z.strictObject({
    sourceId: sourceId.optional(),
    after: contractString({ maxLength: 2048 }).optional(),
    limit: z.int().min(1).max(100),
});
export const sourcePage = z.strictObject({
    items: z.array(sourceInstallation).max(100).readonly(),
    nextCursor: contractString({ maxLength: 2048 }).optional(),
});
export const sourceGet = z.strictObject({ found: z.boolean(), installation: sourceInstallation.optional() });
export const sourceStatusInput = sourceInstallationIdentity.extend({
    expectedRevision: z.int().min(1),
    status: sourceStatus,
});
const sourceSelection = sourceReference.extend({ installationId: identifier });
const sourceGrants = z.strictObject({
    default: z.literal("allow-selected"),
    denied: z
        .array(z.strictObject({ sourceId, capabilityId: contractString({ minLength: 1, maxLength: 128 }) }))
        .max(4096)
        .readonly(),
});
export const sourceSelections = z.strictObject({
    revision: z.int().min(1),
    selections: z.array(sourceSelection).max(128).readonly(),
    grants: sourceGrants,
});
export const sourceReplaceInput = z.strictObject({
    expectedRevision: z.int().min(0),
    selections: z.array(sourceSelection).max(128).readonly(),
    grants: sourceGrants,
});
const refusal = z.strictObject({ message: contractString({ minLength: 1, maxLength: 2048 }) });
export const sourceAdministrationErrors = {
    INVALID_INPUT: { retryable: false, output: refusal },
    FORBIDDEN: { retryable: false, output: refusal },
    NOT_FOUND: { retryable: false, output: refusal },
    REVISION_CONFLICT: { retryable: false, output: refusal },
    INVALID_STATE: { retryable: false, output: refusal },
    CORE_UNAVAILABLE: { retryable: true, output: refusal },
} as const;
export const sourceAdministrationBinding = (method: "QUERY" | "POST", path: string) =>
    ({
        id: "http",
        transport: "http",
        method,
        path,
        input: { body: true },
        response: {
            successStatuses: [200],
            contentTypes: ["application/json"],
            errorStatuses: {
                INVALID_INPUT: 422,
                FORBIDDEN: 403,
                NOT_FOUND: 404,
                REVISION_CONFLICT: 409,
                INVALID_STATE: 409,
                CORE_UNAVAILABLE: 503,
            },
        },
    }) as const;

import { z, contractString } from "@bernouy/ulvia-sdk";
export const workspaceId = contractString({ format: "uuid", minLength: 36, maxLength: 36 });
export const workspaceRevision = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
const timestamp = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
export const workspaceView = z.strictObject({
    id: workspaceId,
    imageDigest: contractString({ maxLength: 71, minLength: 71 }),
    revision: workspaceRevision,
    incarnation: workspaceRevision,
    state: z.enum(["creating", "active", "suspending", "suspended", "resuming", "failed", "deleting", "deleted"]),
    createdAt: timestamp,
    lastActivityAt: timestamp,
    expiresAt: timestamp,
    failure: contractString({ maxLength: 256 }).nullable(),
    savedGeneration: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
    snapshotBytes: timestamp,
});
export const workspaceTarget = z.strictObject({ workspaceId, expectedIncarnation: workspaceRevision });
export const workspaceErrors = Object.fromEntries(
    [
        "INVALID_INPUT",
        "FORBIDDEN",
        "NOT_FOUND",
        "STALE_TARGET",
        "IDEMPOTENCY_CONFLICT",
        "CORE_UNAVAILABLE",
        "BUSY",
        "QUOTA_EXCEEDED",
        "RECOVERY_REQUIRED",
        "RESULT_EXPIRED",
    ].map((code) => [
        code,
        {
            retryable: ["BUSY", "CORE_UNAVAILABLE"].includes(code),
            output: z.strictObject({ message: contractString({ maxLength: 2048 }) }),
        },
    ]),
);
export const workspaceBindings = (name: string, command: boolean) => [
    {
        id: "http",
        transport: "http" as const,
        method: command ? ("POST" as const) : ("QUERY" as const),
        path: `/sandbox/${name.replaceAll(".", "/")}`,
        input: { body: true as const },
        response: {
            successStatuses: [200],
            contentTypes: ["application/json"],
            errorStatuses: {
                INVALID_INPUT: 422,
                FORBIDDEN: 403,
                NOT_FOUND: 404,
                STALE_TARGET: 409,
                IDEMPOTENCY_CONFLICT: 409,
                CORE_UNAVAILABLE: 503,
                BUSY: 409,
                QUOTA_EXCEEDED: 429,
                RECOVERY_REQUIRED: 409,
                RESULT_EXPIRED: 410,
            },
        },
    },
];

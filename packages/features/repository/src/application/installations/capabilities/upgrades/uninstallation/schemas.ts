import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";

export const uninstallationInput = z.strictObject({
    expectedRevision: z
        .int()
        .min(0)
        .max(Number.MAX_SAFE_INTEGER - 1),
});
export const uninstallationOutput = z.strictObject({
    operationId: contractString({ minLength: 71, maxLength: 71 }),
    status: contractString({ enum: ["prepared", "applying", "completed", "cancelled"], maxLength: 16 }),
    revision: z.int().min(0),
});
const refusal = z.strictObject({ message: contractString({ minLength: 1, maxLength: 2048 }) });
export const uninstallationErrors = {
    FORBIDDEN: { retryable: false, output: refusal },
    INVALID_INPUT: { retryable: false, output: refusal },
    NOT_FOUND: { retryable: false, output: refusal },
    REVISION_CONFLICT: { retryable: false, output: refusal },
    UPGRADE_IN_PROGRESS: { retryable: true, output: refusal },
    CORE_UNAVAILABLE: { retryable: true, output: refusal },
    IN_USE: {
        retryable: false,
        output: refusal.extend({
            issues: z
                .array(
                    z.strictObject({
                        code: contractString({ maxLength: 96 }),
                        location: contractString({ maxLength: 4096 }),
                        message: contractString({ maxLength: 4096 }),
                    }),
                )
                .max(1024)
                .readonly()
                .optional(),
            issueCount: z.int().min(0).optional(),
        }),
    },
};
export const uninstallationStatuses = {
    FORBIDDEN: 403,
    INVALID_INPUT: 422,
    NOT_FOUND: 404,
    REVISION_CONFLICT: 409,
    UPGRADE_IN_PROGRESS: 423,
    CORE_UNAVAILABLE: 503,
    IN_USE: 409,
};

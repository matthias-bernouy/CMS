import { z } from "@bernouy/ulvia-sdk";
const integer = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
const binding = { scope: z.string().min(1), owner: z.string().min(1), conversationId: z.uuid() };
/** Persisted archive state has no historical readers, defaults or repair path. */
export const headSchema = z
    .object({
        ...binding,
        sequence: integer,
        failures: integer,
        bytes: integer,
        baselineSequence: integer.min(1).nullable(),
    })
    .refine(
        (value) =>
            value.failures <= value.sequence &&
            (value.baselineSequence === null || value.baselineSequence <= value.sequence),
    );
export type DiagnosticHead = z.infer<typeof headSchema>;
export const resourceLimitsSchema = z.object({
    ...binding,
    bytes: integer.max(8 * 1024 ** 2),
    feedback: integer.max(512),
    exports: integer.max(128),
});

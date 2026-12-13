import { z, contractString } from "@bernouy/ulvia-sdk";
const text = (maxLength: number) => contractString({ maxLength });
export const uuid = contractString({ format: "uuid", minLength: 36, maxLength: 36 });
const integer = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
export const target = z.strictObject({ conversationId: uuid });
export const evidence = z.strictObject({
    id: uuid,
    conversationId: uuid,
    runId: uuid.nullable(),
    sequence: integer,
    kind: text(128),
    at: text(40),
    traceId: text(128).nullable(),
    invocationId: text(128).nullable(),
    parentInvocationId: text(128).nullable(),
    digest: text(71),
    byteLength: integer,
    parts: integer,
    redacted: z.boolean(),
});
export const pageInput = target.extend({
    after: integer.optional(),
    through: integer.optional(),
    limit: z.int().min(1).max(50).optional(),
});
export const page = z.strictObject({
    items: z.array(evidence).max(50),
    nextCursor: integer.nullable(),
    through: integer,
    gaps: integer,
    baselineCaptured: z.boolean(),
});
export const partInput = target.extend({ evidenceId: uuid, part: integer });
export const part = z.strictObject({
    evidenceId: uuid,
    part: integer,
    total: integer,
    encoding: z.literal("utf8-json"),
    content: text(262144),
    digest: text(71),
});
export const feedbackInput = target.extend({
    id: uuid,
    runId: uuid,
    rating: z.enum(["success", "partial", "failure"]),
    comment: text(8000),
    expected: text(8000),
    observedRevision: z.int().min(1).max(Number.MAX_SAFE_INTEGER),
});
export const feedback = feedbackInput.extend({ createdAt: text(40) });
export const exportInput = target.extend({ id: uuid, expectedRevision: z.int().min(1).max(Number.MAX_SAFE_INTEGER) });
export const exportManifest = z.strictObject({
    id: uuid,
    conversationId: uuid,
    conversationRevision: integer,
    createdAt: text(40),
    through: integer,
    gaps: integer,
    coverage: z.enum(["captured", "partial"]),
    conversationJson: text(2097152),
});

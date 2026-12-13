import { z, contractString } from "@bernouy/ulvia-sdk";
const text = (maxLength: number) => contractString({ maxLength });
const id = contractString({ format: "uuid", minLength: 36, maxLength: 36 });
const epoch = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
export const sandboxJob = z.strictObject({
    id,
    kind: text(128),
    revision: epoch,
    state: z.enum(["queued", "running", "succeeded", "failed", "uncertain", "cancelled"]),
    createdAt: text(64),
    updatedAt: text(64),
    deadlineAt: text(64),
    outputJson: text(262144).nullable(),
    error: z.strictObject({ code: text(128), message: text(2048) }).nullable(),
});

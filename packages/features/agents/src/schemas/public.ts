import { z, contractString } from "@bernouy/ulvia-sdk";
export const text = (maxLength: number) => contractString({ maxLength });
export const id = contractString({ format: "uuid", minLength: 36, maxLength: 36 });
export const revision = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
export const event = z.strictObject({ at: text(64), type: text(128), text: text(16384) });
export const run = z.strictObject({
    id,
    state: z.enum(["running", "succeeded", "blocked", "needs_input", "paused", "uncertain", "failed", "cancelled"]),
    steps: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
    usage: z.strictObject({
        input: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
        output: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
    }),
    usageUncertain: z.boolean(),
    events: z.array(event).max(256),
    error: text(1024).nullable(),
    activity: z
        .strictObject({
            events: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
            toolCalls: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
            lastAt: text(64),
            latestType: text(128),
            progress: text(512).nullable(),
        })
        .optional(),
});
export const conversation = z.strictObject({
    id,
    revision,
    title: text(160),
    createdAt: text(64),
    updatedAt: text(64),
    messages: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), text: text(65536) })).max(100),
    runs: z.array(run).max(50),
});
export const legacyRun = run.omit({ activity: true }).extend({ steps: z.int().min(0).max(256) });
export const legacyConversation = conversation.extend({ runs: z.array(legacyRun).max(50) });

import { z } from "@bernouy/ulvia-sdk";
const id = z.uuid(),
    offset = z.int().min(0).max(4194304);
export const binaryOperation = z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("download") }),
    z.strictObject({ action: z.literal("read"), id, offset }),
    z.strictObject({
        action: z.literal("begin"),
        size: offset,
        contentType: z.string().min(1).max(255),
        digest: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
    }),
    z.strictObject({ action: z.literal("write"), id, offset, base64: z.string().max(87384) }),
    z.strictObject({ action: z.literal("commit"), id }),
    z.strictObject({ action: z.literal("release"), id }),
]);
export type BinaryOperation = z.infer<typeof binaryOperation>;

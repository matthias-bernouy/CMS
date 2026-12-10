import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";

export const usageConsumerSchema = z.strictObject({
    kind: contractString({ enum: ["page", "bloc", "collection"], maxLength: 10 }),
    id: contractString({ maxLength: 512 }),
    path: contractString({ maxLength: 4096 }).optional(),
    revision: z.int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    version: contractString({ maxLength: 64 }).optional(),
    digest: contractString({ maxLength: 71 }).optional(),
    definitionId: contractString({ maxLength: 512 }).optional(),
    draftRevision: z.int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    publishedRevision: z.int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
    state: contractString({ enum: ["draft", "published", "artifact", "catalogue"], maxLength: 9 }).optional(),
});

export const usageResourceSchema = z.strictObject({
    collectionId: contractString({ maxLength: 193 }),
    kind: contractString({ maxLength: 32 }),
    id: contractString({ maxLength: 512 }),
});

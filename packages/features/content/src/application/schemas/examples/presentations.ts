import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";
const key = contractString({ minLength: 1, maxLength: 120 });
const label = contractString({ minLength: 1, maxLength: 4096 });
const classification = z.strictObject({ key, label }).readonly();
export const presentationGetInputSchema = z.strictObject({
    collectionId: contractString({ minLength: 1, maxLength: 193 }),
    blocId: contractString({ minLength: 1, maxLength: 512 }),
    locale: contractString({ minLength: 1, maxLength: 64 }).optional(),
    themeMode: z.enum(["light", "dark"]).optional(),
});
export const presentationGetOutputSchema = z
    .strictObject({
        collectionId: contractString({ maxLength: 193 }),
        blocId: contractString({ maxLength: 512 }),
        releaseDigest: contractString({ minLength: 71, maxLength: 71 }),
        revision: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
        renderPath: contractString({ minLength: 1, maxLength: 2048 }),
        document: z.strictObject({ html: contractString({ maxLength: 1048576 }) }).readonly(),
    })
    .readonly();
export const blocCatalogueInputSchema = z.strictObject({
    collectionId: contractString({ minLength: 1, maxLength: 193 }),
    locale: contractString({ minLength: 1, maxLength: 64 }),
    offset: z.int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    limit: z.int().min(1).max(100).optional(),
});
export const blocCatalogueOutputSchema = z
    .strictObject({
        collectionId: contractString({ maxLength: 193 }),
        revision: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
        total: z.int().min(0).max(1024),
        offset: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
        limit: z.int().min(1).max(100),
        items: z
            .array(
                z
                    .strictObject({
                        id: contractString({ maxLength: 512 }),
                        label,
                        description: contractString({ maxLength: 4096 }),
                        category: classification,
                        subcategory: classification.optional(),
                        tags: z.array(classification).max(16).readonly(),
                        kind: z.enum(["component", "composition"]),
                        hasPresentation: z.boolean(),
                    })
                    .readonly(),
            )
            .max(100)
            .readonly(),
    })
    .readonly();

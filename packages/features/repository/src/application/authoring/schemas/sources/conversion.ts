import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";
const key = contractString({ minLength: 1, maxLength: 120 });
export const collectionSourceConversionInputSchema = z.strictObject({
    sourceJson: contractString({ maxLength: 8388608 }).meta({ sensitive: true }),
    classifications: z
        .array(
            z.strictObject({
                blocId: contractString({ minLength: 1, maxLength: 512 }),
                category: key,
                subcategory: key.optional(),
                tags: z.array(key).max(16).optional(),
            }),
        )
        .max(1024)
        .optional(),
});
export const collectionSourceConversionOutputSchema = z.strictObject({
    valid: z.boolean(),
    changed: z.boolean(),
    needsNewVersion: z.boolean(),
    sourceJson: contractString({ maxLength: 8388608 }).meta({ sensitive: true }).optional(),
    diagnostics: z
        .array(
            z.strictObject({
                path: contractString({ maxLength: 512 }),
                code: contractString({ maxLength: 120 }),
                message: contractString({ maxLength: 1024 }),
                severity: z.enum(["error", "warning"]),
            }),
        )
        .max(128),
    omittedDiagnostics: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
});

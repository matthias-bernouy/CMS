import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";

const digest = contractString({ minLength: 71, maxLength: 71 });
const sourcePath = contractString({
    minLength: 1,
    maxLength: 256,
});

/** Shared by Repository refusals and CMS publication operation results. */
export const publicationDiagnosticSchema = z.strictObject({
    code: contractString({
        maxLength: 32,
        enum: ["invalid_sources", "compilation_failed", "validation_failed", "build_mismatch"],
    }),
    expectedDigest: digest.optional(),
    actualDigest: digest.optional(),
    issues: z
        .array(
            z.strictObject({
                code: contractString({ minLength: 1, maxLength: 96 }),
                message: contractString({ minLength: 1, maxLength: 512 }),
                path: sourcePath.optional(),
                attribute: contractString({ minLength: 1, maxLength: 256 }).optional(),
            }),
        )
        .max(3)
        .optional(),
});

export type PublicationDiagnostic = z.output<typeof publicationDiagnosticSchema>;

import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";
import { publicationDiagnosticSchema } from "repository/application/schemas/publicationDiagnostic";
import { repositoryFailureSchema } from "repository/application/schemas/repositoryFailure";
export const messageErrorSchema = z
    .strictObject({
        message: contractString({ minLength: 1, maxLength: 2048 }),
        repositoryFailure: repositoryFailureSchema.optional(),
    })
    .readonly();

export const publicationRefusalSchema = z
    .strictObject({
        message: contractString({ minLength: 1, maxLength: 2048 }),
        publicationDiagnostic: publicationDiagnosticSchema.optional(),
        repositoryFailure: repositoryFailureSchema.optional(),
        publicationCode: contractString({
            maxLength: 32,
            enum: [
                "immutable_conflict",
                "identity_changed",
                "version_order",
                "stable_resource",
                "major_required",
                "minor_required",
            ],
        }).optional(),
        publicationResource: z
            .strictObject({
                kind: contractString({
                    maxLength: 16,
                    enum: ["bloc", "theme-token", "configuration", "text", "asset", "state"],
                }),
                id: contractString({ maxLength: 512 }),
            })
            .readonly()
            .optional(),
        publicationState: contractString({ maxLength: 15, enum: ["sources-pending", "unknown"] }).optional(),
        preparationId: contractString({ maxLength: 36 }).optional(),
        digest: contractString({ maxLength: 71 }).optional(),
    })
    .readonly();

export const publicationRecoverySchema = z
    .strictObject({
        message: contractString({ minLength: 1, maxLength: 2048 }),
        repositoryFailure: repositoryFailureSchema.optional(),
        publicationState: contractString({ maxLength: 15, enum: ["sources-pending", "unknown"] }).optional(),
        preparationId: contractString({ maxLength: 36 }).optional(),
        digest: contractString({ maxLength: 71 }).optional(),
    })
    .readonly();

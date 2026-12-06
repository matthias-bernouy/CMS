import { publicationRefusalSchema } from "./errors/models";
import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";
import { publishInputSchema, publishCollectionOutputSchema } from "./publication";
export const publicationOperationInputSchema = publishInputSchema.extend({
    operationId: contractString({ minLength: 1, maxLength: 36, format: "uuid" }),
});
export const publicationOperationOutputSchema = z.strictObject({
    operationId: contractString({ minLength: 1, maxLength: 36, format: "uuid" }),
    status: contractString({ enum: ["queued", "running", "succeeded", "failed"], maxLength: 16 }),
    result: publishCollectionOutputSchema.optional(),
    errorOutput: publicationRefusalSchema.optional(),
    errorCode: contractString({ minLength: 1, maxLength: 96 }).optional(),
});

export const listPublicationOperationsInputSchema = z.strictObject({
    cursor: contractString({ format: "uuid", maxLength: 36 }).optional(),
    limit: z.int().min(1).max(100).optional(),
});
export const listPublicationOperationsOutputSchema = z.strictObject({
    items: z
        .array(
            z.strictObject({
                operationId: contractString({ format: "uuid", maxLength: 36 }),
                preparationId: publishInputSchema.shape.preparationId,
                expectedDigest: publishInputSchema.shape.expectedDigest,
                status: contractString({ enum: ["queued", "running", "succeeded", "failed"], maxLength: 16 }),
                createdAt: contractString({ format: "date-time", maxLength: 40 }),
                updatedAt: contractString({ format: "date-time", maxLength: 40 }),
                errorCode: contractString({ maxLength: 96 }).optional(),
            }),
        )
        .max(100)
        .readonly(),
    nextCursor: contractString({ format: "uuid", maxLength: 36 }).optional(),
});

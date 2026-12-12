import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";
export const publishInputSchema = z.strictObject({
    preparationId: contractString({ maxLength: 36 }),
    expectedDigest: contractString({ maxLength: 71 }),
});

export const publishSourceOutputSchema = z
    .strictObject({
        repositoryId: contractString({ maxLength: 96 }),
        publisherId: contractString({ maxLength: 96 }),
        sourceId: contractString({ maxLength: 193 }),
        version: contractString({ maxLength: 64 }),
        digest: contractString({ maxLength: 71 }),
        kind: contractString({ maxLength: 8, enum: ["source"] }),
        added: z.boolean(),
    })
    .readonly();

export const publishCollectionOutputSchema = z
    .strictObject({
        repositoryId: contractString({ maxLength: 96 }),
        publisherId: contractString({ maxLength: 96 }),
        collectionId: contractString({ maxLength: 193 }),
        version: contractString({ maxLength: 64 }),
        digest: contractString({ maxLength: 71 }),
        kind: contractString({ maxLength: 16 }),
        added: z.boolean(),
    })
    .readonly();

export const publishWorkflowOutputSchema = publishSourceOutputSchema
    .unwrap()
    .omit({ sourceId: true, kind: true })
    .extend({
        workflowId: contractString({ maxLength: 225 }),
        kind: contractString({ maxLength: 8, enum: ["workflow"] as const }),
    })
    .readonly();

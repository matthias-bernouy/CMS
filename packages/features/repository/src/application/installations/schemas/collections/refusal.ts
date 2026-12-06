import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";
import { COLLECTION_INSTALLATION_REASONS } from "repository/collections/installations/core/resourceIsolation/errors";

export const collectionRefusalSchema = z.strictObject({
    message: contractString({ minLength: 1, maxLength: 2048 }),
    reason: contractString({ enum: [...COLLECTION_INSTALLATION_REASONS], maxLength: 32 }).optional(),
    collectionId: contractString({ maxLength: 193 }).optional(),
    dependencyCollectionId: contractString({ maxLength: 193 }).optional(),
    resourceKind: contractString({ maxLength: 32 }).optional(),
    resourceId: contractString({ maxLength: 512 }).optional(),
    versionRange: contractString({ maxLength: 256 }).optional(),
    installedVersion: contractString({ maxLength: 64 }).optional(),
    dependencyPath: z
        .array(contractString({ maxLength: 193 }))
        .max(32)
        .readonly()
        .optional(),
    truncated: z.boolean().optional(),
    expectedRevision: z.int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    actualRevision: z.int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
});

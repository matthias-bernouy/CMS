import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";

const collectionArchiveCoordinate = z.strictObject({
    publisherId: contractString({ minLength: 1, maxLength: 96 }),
    collectionId: contractString({ minLength: 1, maxLength: 193 }),
    namespaceRevision: z.int().min(1),
});
export const collectionArchiveMutation = collectionArchiveCoordinate.extend({
    expectedRevision: z
        .int()
        .min(0)
        .max(Number.MAX_SAFE_INTEGER - 1),
});
export const collectionArchiveVersion = contractString({ minLength: 1, maxLength: 128 });
export const collectionArchiveReason = contractString({ minLength: 1, maxLength: 1024 });
const archive = z.strictObject({
    status: contractString({ enum: ["active", "archived", "purging", "deleted"], maxLength: 16 }),
    reason: collectionArchiveReason.nullable(),
    archivedAt: contractString({ maxLength: 64 }).nullable(),
    purgeAfter: contractString({ maxLength: 64 }).nullable(),
    blockers: z
        .array(contractString({ maxLength: 2048 }))
        .max(100)
        .readonly(),
});
export const collectionArchiveOutput = z.strictObject({
    revision: z.int().min(0),
    retentionDays: z.int().min(1).max(3650),
    collection: archive,
    versions: z
        .array(archive.extend({ version: collectionArchiveVersion }))
        .max(100)
        .readonly(),
    versionCount: z.int().min(0).max(20000),
    nextCursor: contractString({ maxLength: 128 }).optional(),
});
export const collectionArchiveQuery = collectionArchiveCoordinate.extend({
    version: collectionArchiveVersion.optional(),
    limit: z.int().min(1).max(100).optional(),
    cursor: contractString({ maxLength: 128 }).optional(),
});

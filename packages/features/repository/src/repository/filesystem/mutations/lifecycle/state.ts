import { z } from "zod";
import { isResourceId, resourcePublisher } from "@bernouy/ulvia-sources/language/protocol";
import { isCanonicalSemVer } from "@bernouy/ulvia-sources/language/compatibility";
import { RepositoryRequestError } from "repository/repository/core/errors";

const timestamp = z.iso.datetime();
const archiveSchema = z.strictObject({
    status: z.enum(["archived", "purging", "deleted"]),
    reason: z.string().min(1).max(1024),
    archivedAt: timestamp,
    purgeAfter: timestamp,
    blockers: z.array(z.string().max(2048)).max(100),
});
export const lifecycleSchema = z.strictObject({
    schema: z.literal("ulvia.collection-lifecycle.v1"),
    publisherId: z.string().min(1).max(96),
    collectionId: z.string().min(1).max(193),
    revision: z.int().min(1),
    collection: archiveSchema.extend({ versions: z.array(z.string().refine(isCanonicalSemVer)).max(10000) }).nullable(),
    versions: z
        .record(
            z.string().refine(isCanonicalSemVer),
            archiveSchema.extend({
                digest: z.string().regex(/^sha256:[0-9a-f]{64}$/u),
            }),
        )
        .refine((value) => Object.keys(value).length <= 10000),
});
export type CollectionLifecycle = z.output<typeof lifecycleSchema>;
export type CollectionArchive = z.output<typeof archiveSchema>;
export type CollectionCoordinate = Readonly<{ publisherId: string; collectionId: string }>;
export type ArchiveMutation = CollectionCoordinate &
    Readonly<{
        version?: string;
        expectedRevision: number;
        reason?: string;
    }>;

export function assertCoordinate(input: CollectionCoordinate & { version?: string }): void {
    if (
        !isResourceId(input.collectionId) ||
        resourcePublisher(input.collectionId) !== input.publisherId ||
        (input.version !== undefined && !isCanonicalSemVer(input.version))
    ) {
        throw new RepositoryRequestError("REJECTED", "Invalid collection coordinate");
    }
}
export function effectiveArchive(state: CollectionLifecycle | null, version: string): CollectionArchive | null {
    const own = state?.versions[version];
    if (own?.status === "purging" || own?.status === "deleted") {
        return own;
    }
    return state?.collection ?? own ?? null;
}

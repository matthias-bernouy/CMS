import type { ArchiveMutation, CollectionArchive, CollectionLifecycle } from "./state";
import { CollectionLifecycleStorage } from "./storage";
import { collectionVersions } from "./evidence/metadata";
import { LocalCollectionRepository } from "../../artifacts/collections";
import { RepositoryRequestError } from "repository/repository/core/errors";

/** Called under the Repository write lock and current namespace ownership fence. */
export async function changeArchive(
    storage: CollectionLifecycleStorage,
    input: ArchiveMutation,
    archive: boolean,
    now: number,
    retentionDays: number,
) {
    const stored = await storage.read(input);
    if ((stored?.revision ?? 0) !== input.expectedRevision) {
        throw new RepositoryRequestError("REJECTED", "Collection lifecycle revision changed");
    }
    const state: CollectionLifecycle = stored ?? {
        schema: "ulvia.collection-lifecycle.v1",
        publisherId: input.publisherId,
        collectionId: input.collectionId,
        revision: 0,
        collection: null,
        versions: {},
    };
    const current = input.version === undefined ? state.collection : state.versions[input.version];
    if (
        state.collection?.status === "purging" ||
        state.collection?.status === "deleted" ||
        current?.status === "purging" ||
        current?.status === "deleted"
    ) {
        throw new RepositoryRequestError("REJECTED", "Collection deletion has started or completed");
    }
    if (input.version !== undefined && state.collection) {
        throw new RepositoryRequestError("REJECTED", "Restore the collection before changing an individual version");
    }
    let digest: string | undefined;
    if (input.version !== undefined) {
        const artifact = await new LocalCollectionRepository(storage.root).getMetadata(
            input.publisherId,
            input.collectionId,
            input.version,
        );
        if (!artifact) {
            throw new RepositoryRequestError("NOT_FOUND", "Collection version is not published");
        }
        digest = artifact.digest;
    } else if (!(await collectionVersions(storage.root, input)).length) {
        throw new RepositoryRequestError("NOT_FOUND", "Collection is not published");
    }
    let next: CollectionArchive | null = null;
    if (archive) {
        const reason = input.reason?.trim();
        if (!reason || reason.length > 1024) {
            throw new RepositoryRequestError("REJECTED", "An archive reason is required");
        }
        // Repeated archiving cannot extend an existing deletion deadline.
        if (current) {
            throw new RepositoryRequestError("REJECTED", "Collection target is already archived");
        }
        next = {
            status: "archived",
            reason,
            archivedAt: new Date(now).toISOString(),
            purgeAfter: new Date(now + retentionDays * 86400000).toISOString(),
            blockers: [],
        };
    } else if (!current || Date.parse(current.purgeAfter) <= now) {
        throw new RepositoryRequestError("REJECTED", "Collection target is not restorable");
    }
    if (input.version === undefined) {
        state.collection = next ? { ...next, versions: await collectionVersions(storage.root, input) } : null;
    } else if (next) {
        state.versions[input.version] = { ...next, digest: digest! };
    } else {
        delete state.versions[input.version];
    }
    state.revision++;
    await storage.write(state);
}

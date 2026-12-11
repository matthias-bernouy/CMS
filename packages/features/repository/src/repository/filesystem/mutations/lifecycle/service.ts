import { createHash } from "node:crypto";
import type { ArchiveMutation, CollectionCoordinate, CollectionArchive } from "./state";
import { assertCoordinate, effectiveArchive } from "./state";
import { CollectionLifecycleStorage } from "./storage";
import { collectionVersions } from "./evidence/metadata";
import { changeArchive } from "./transitions";
import { purgeArchivedCollection } from "./purge";
import { withRepositoryReadLock, withRepositoryWriteLock } from "../../core/lock";
import { RepositoryRequestError } from "repository/repository/core/errors";

export type ArchiveQuery = CollectionCoordinate & Readonly<{ version?: string; cursor?: string; limit?: number }>;
export class FilesystemCollectionLifecycle {
    private readonly storage: CollectionLifecycleStorage;
    private iterator?: AsyncGenerator<CollectionCoordinate>;
    constructor(
        root: string,
        invalidate: () => void = () => {},
        private readonly retentionDays = 30,
        private readonly now: () => number = Date.now,
    ) {
        if (!Number.isSafeInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
            throw new RangeError("Collection archive retention must be between 1 and 3650 days");
        }
        this.storage = new CollectionLifecycleStorage(root, invalidate);
    }
    async get(input: ArchiveQuery) {
        return withRepositoryReadLock(this.storage.root, () => this.readState(input));
    }
    private async readState(input: ArchiveQuery) {
        assertCoordinate(input);
        const state = await this.storage.read(input);
        const physical = await collectionVersions(this.storage.root, input);
        const versions = [...new Set([...physical, ...Object.keys(state?.versions ?? {})])].sort();
        if (!versions.length && !state) {
            throw new RepositoryRequestError("NOT_FOUND");
        }
        const revision = state?.revision ?? 0;
        const fingerprint = createHash("sha256")
            .update(JSON.stringify([input.publisherId, input.collectionId, revision, versions]))
            .digest("hex");
        const cursor = input.cursor?.split(":");
        const offset = cursor ? Number(cursor[1]) : 0;
        const limit = input.limit ?? 50;
        if (
            (cursor && (cursor.length !== 2 || cursor[0] !== fingerprint)) ||
            !Number.isSafeInteger(offset) ||
            offset < 0 ||
            offset > versions.length ||
            (input.version !== undefined && input.cursor !== undefined) ||
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 100
        ) {
            throw new RepositoryRequestError("REJECTED", "Collection archive cursor or limit is invalid");
        }
        if (input.version && !versions.includes(input.version)) {
            throw new RepositoryRequestError("NOT_FOUND");
        }
        const selected = input.version ? [input.version] : versions.slice(offset, offset + limit);
        return {
            revision,
            retentionDays: this.retentionDays,
            collection: view(state?.collection ?? null),
            versions: selected.map((version) => ({ version, ...view(effectiveArchive(state, version)) })),
            versionCount: versions.length,
            ...(!input.version && offset + limit < versions.length
                ? { nextCursor: `${fingerprint}:${offset + limit}` }
                : {}),
        };
    }
    async change(input: ArchiveMutation, archive: boolean) {
        assertCoordinate(input);
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
            throw new RepositoryRequestError("REJECTED", "Collection archive revision is invalid");
        }
        return withRepositoryWriteLock(this.storage.root, async () => {
            await changeArchive(this.storage, input, archive, this.now(), this.retentionDays);
            return this.readState(input);
        });
    }
    /** One bounded round-robin work batch; pending hints survive process death. */
    async purgeDue(limit = 25): Promise<void> {
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
            throw new RangeError("Invalid purge batch size");
        }
        this.iterator ??= this.storage.pending();
        for (let scanned = 0; scanned < limit; scanned++) {
            const entry = await this.iterator.next();
            if (entry.done) {
                this.iterator = undefined;
                break;
            }
            await withRepositoryWriteLock(this.storage.root, async () => {
                const state = await this.storage.read(entry.value);
                if (state) {
                    await purgeArchivedCollection(this.storage, state, this.now());
                    await this.storage.clearSettledHint(state);
                } else {
                    await this.storage.clearHint(entry.value);
                }
            });
        }
    }
    async close() {
        await this.iterator?.return(undefined);
        this.iterator = undefined;
    }
}
function view(archive: CollectionArchive | null) {
    return {
        status: archive?.status ?? ("active" as const),
        reason: archive?.reason ?? null,
        archivedAt: archive?.archivedAt ?? null,
        purgeAfter: archive?.purgeAfter ?? null,
        blockers: archive?.blockers ?? [],
    };
}

import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { opendir, readFile, rename, rm, stat } from "node:fs/promises";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { durableWriteFile, ensureDurableDirectory, syncDirectory } from "../../core/durable";
import { assertCoordinate, lifecycleSchema } from "./state";
import type { CollectionCoordinate, CollectionLifecycle } from "./state";

const MAX_BYTES = 16 * 1024 * 1024;
export class CollectionLifecycleStorage {
    constructor(
        readonly root: string,
        private readonly onChanged: () => void = () => {},
    ) {}
    async read(coordinate: CollectionCoordinate): Promise<CollectionLifecycle | null> {
        assertCoordinate(coordinate);
        const path = this.path(coordinate);
        const metadata = await stat(path).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") {
                return null;
            }
            throw error;
        });
        if (!metadata) {
            return null;
        }
        if (!metadata.isFile() || metadata.size > MAX_BYTES) {
            throw new Error("Invalid collection lifecycle size");
        }
        const state = lifecycleSchema.parse(parseStrictJson(await readFile(path), MAX_BYTES, 16));
        if (state.publisherId !== coordinate.publisherId || state.collectionId !== coordinate.collectionId) {
            throw new Error("Collection lifecycle identity mismatch");
        }
        return state;
    }
    async write(state: CollectionLifecycle): Promise<void> {
        assertCoordinate(state);
        const bytes = canonicalizeIJson(lifecycleSchema.parse(state));
        if (Buffer.byteLength(bytes) > MAX_BYTES) {
            throw new Error("Collection lifecycle exceeds its byte bound");
        }
        const marker = this.marker(state);
        const pending = hasPendingWork(state);
        // A crash before state publication leaves only a harmless discoverable work hint.
        if (pending) {
            await this.atomic(
                marker,
                canonicalizeIJson({ publisherId: state.publisherId, collectionId: state.collectionId }),
            );
        }
        try {
            await this.atomic(this.path(state), bytes);
        } finally {
            // A failed directory sync can still follow a successful visibility rename.
            this.onChanged();
        }
        if (!pending) {
            await rm(marker, { force: true });
            await syncDirectory(dirname(marker));
        }
    }
    async *pending(): AsyncGenerator<CollectionCoordinate> {
        const directory = await openDirectory(join(this.root, "metadata", "collection-lifecycle", "work"));
        if (!directory) {
            return;
        }
        for await (const entry of directory) {
            if (entry.name.endsWith(".tmp")) {
                continue;
            }
            if (!/^[a-f0-9]{64}\.json$/u.test(entry.name)) {
                throw new Error("Invalid collection lifecycle work hint");
            }
            const path = join(directory.path, entry.name);
            if (
                ((
                    await stat(path).catch((error: NodeJS.ErrnoException) => {
                        if (error.code === "ENOENT") {
                            return null;
                        }
                        throw error;
                    })
                )?.size ?? 0) > 1024
            ) {
                throw new Error("Collection lifecycle hint exceeds its bound");
            }
            const bytes = await readFile(path).catch((error: NodeJS.ErrnoException) => {
                if (error.code === "ENOENT") {
                    return null;
                }
                throw error;
            });
            if (!bytes) {
                continue;
            }
            const value = parseStrictJson(bytes, 1024, 4) as unknown as CollectionCoordinate;
            assertCoordinate(value);
            if (this.marker(value) !== path) {
                throw new Error("Collection lifecycle work hint identity mismatch");
            }
            yield value;
        }
    }
    async clearHint(coordinate: CollectionCoordinate): Promise<void> {
        const path = this.marker(coordinate);
        await rm(path, { force: true });
        await syncDirectory(dirname(path));
    }
    async clearSettledHint(state: CollectionLifecycle): Promise<void> {
        if (!hasPendingWork(state)) {
            await this.clearHint(state);
        }
    }
    private path(coordinate: CollectionCoordinate) {
        return join(this.root, "metadata", "collection-lifecycle", "records", `${key(coordinate)}.json`);
    }
    private marker(coordinate: CollectionCoordinate) {
        return join(this.root, "metadata", "collection-lifecycle", "work", `${key(coordinate)}.json`);
    }
    private async atomic(path: string, bytes: string) {
        await ensureDurableDirectory(dirname(path), this.root);
        const temporary = `${path}.${randomUUID()}.tmp`;
        try {
            await durableWriteFile(temporary, bytes, { mode: 0o600, flag: "wx" });
            await rename(temporary, path);
            await syncDirectory(dirname(path));
        } finally {
            await rm(temporary, { force: true });
        }
    }
}
function hasPendingWork(state: CollectionLifecycle): boolean {
    return (
        (state.collection !== null && state.collection.status !== "deleted") ||
        Object.values(state.versions).some(({ status }) => status !== "deleted")
    );
}
function key(coordinate: CollectionCoordinate) {
    return createHash("sha256").update(`${coordinate.publisherId}\0${coordinate.collectionId}`).digest("hex");
}
async function openDirectory(path: string) {
    return opendir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
}
export async function hasCollectionArchiveWork(root: string): Promise<boolean> {
    const directory = await openDirectory(join(root, "metadata", "collection-lifecycle", "work"));
    if (!directory) {
        return false;
    }
    for await (const _entry of directory) {
        return true;
    }
    return false;
}

import { opendir } from "node:fs/promises";
import { join } from "node:path";
import { resourceName } from "@bernouy/ulvia-contracts/protocol";
import { verifyCollectionPublicationHistory } from "repository/collections/core/admission/history";
import type { CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import type { LocalCollectionRepository } from "./collections";

/** Publication inspects its complete lineage, never unrelated collections or their assets. */
export async function readCollectionHistory(
    root: string,
    next: CollectionRelease,
    repository: LocalCollectionRepository,
) {
    const path = join(root, "releases", next.publisherId, resourceName(next.collectionId));
    const directory = await opendir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    const history: CollectionRelease[] = [];
    if (directory) {
        for await (const entry of directory) {
            if (!entry.isFile() || !entry.name.endsWith(".json")) {
                continue;
            }
            const metadata = await repository.getMetadata(next.publisherId, next.collectionId, entry.name.slice(0, -5));
            if (!metadata) {
                throw new Error("Publication history changed during finalization");
            }
            history.push(metadata.release);
        }
    }
    return history;
}

/** Preflight inspects one lineage, including yanked releases; incomplete evidence never means compatible. */
export async function checkCollectionHistory(
    root: string,
    next: CollectionRelease,
    repository: LocalCollectionRepository,
): Promise<boolean> {
    const path = join(root, "releases", next.publisherId, resourceName(next.collectionId));
    const directory = await opendir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    if (!directory) {
        return true;
    }
    const history: CollectionRelease[] = [];
    let bytes = 0;
    let scanned = 0;
    for await (const entry of directory) {
        if (++scanned > 256) {
            return false;
        }
        if (!entry.isFile() || !entry.name.endsWith(".json")) {
            continue;
        }
        if (history.length >= 64) {
            return false;
        }
        const metadata = await repository.getMetadata(next.publisherId, next.collectionId, entry.name.slice(0, -5));
        if (!metadata) {
            throw new Error("Publication history changed during preflight");
        }
        bytes += Buffer.byteLength(metadata.canonicalJson);
        if (bytes > 32 * 1024 * 1024) {
            return false;
        }
        history.push(metadata.release);
    }
    await verifyCollectionPublicationHistory(history, next);
    return true;
}

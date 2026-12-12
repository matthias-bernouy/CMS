import { readPublicationHistory } from "../mutations/lifecycle/evidence/history";
import { opendir } from "node:fs/promises";
import { join } from "node:path";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { verifyCollectionPublicationHistory } from "repository/collections/core/admission/history";
import type { CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import type { LocalCollectionRepository } from "./collections";

/** Publication inspects its complete lineage, never unrelated collections or their assets. */
export async function readCollectionHistory(
    root: string,
    next: CollectionRelease,
    repository: LocalCollectionRepository,
) {
    const history: CollectionRelease[] = await readPublicationHistory(root, next);
    const path = join(root, "releases", next.publisherId, resourceName(next.collectionId));
    const directory = await opendir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    if (directory) {
        for await (const entry of directory) {
            if (!entry.isFile() || !entry.name.endsWith(".json")) {
                continue;
            }
            const metadata = await repository.getMetadata(next.publisherId, next.collectionId, entry.name.slice(0, -5));
            if (!metadata) {
                if (history.some((release) => `${release.version}.json` === entry.name)) {
                    continue;
                }
                throw new Error("Publication history changed during finalization");
            }
            const previous = history.findIndex((release) => release.version === metadata.release.version);
            if (previous !== -1) {
                history.splice(previous, 1);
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
    const history: CollectionRelease[] = await readPublicationHistory(root, next);
    const path = join(root, "releases", next.publisherId, resourceName(next.collectionId));
    const directory = await opendir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    let bytes = Buffer.byteLength(JSON.stringify(history));
    if (history.length > 64 || bytes > 32 * 1024 * 1024) {
        await directory?.close();
        return false;
    }
    if (!directory) {
        await verifyCollectionPublicationHistory(history, next);
        return true;
    }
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
            if (history.some((release) => `${release.version}.json` === entry.name)) {
                continue;
            }
            throw new Error("Publication history changed during preflight");
        }
        bytes += Buffer.byteLength(metadata.canonicalJson);
        if (bytes > 32 * 1024 * 1024) {
            return false;
        }
        const previous = history.findIndex((release) => release.version === metadata.release.version);
        if (previous !== -1) {
            history.splice(previous, 1);
        }
        history.push(metadata.release);
    }
    await verifyCollectionPublicationHistory(history, next);
    return true;
}

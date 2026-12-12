import { opendir } from "node:fs/promises";
import { join } from "node:path";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { LocalCollectionRepository } from "../../../artifacts/collections";
import { RepositoryRequestError } from "repository/repository/core/errors";
import type { CollectionCoordinate } from "../state";

export async function collectionVersions(root: string, coordinate: CollectionCoordinate) {
    const path = join(root, "releases", coordinate.publisherId, resourceName(coordinate.collectionId));
    const directory = await opendir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    const versions: string[] = [];
    if (directory) {
        for await (const entry of directory) {
            if (entry.isFile() && entry.name.endsWith(".json")) {
                if (versions.length >= 10000) {
                    throw new RepositoryRequestError("REJECTED", "Collection history exceeds its bound");
                }
                versions.push(entry.name.slice(0, -5));
            }
        }
    }
    return versions.sort();
}

/** Global dependency evidence is metadata-only and fails closed at fixed document/byte bounds. */
export async function boundedCollectionMetadata(root: string) {
    return new LocalCollectionRepository(root).listMetadata({
        maxDocuments: 10000,
        maxBytes: 64 * 1024 * 1024,
        maxEntries: 30000,
    });
}

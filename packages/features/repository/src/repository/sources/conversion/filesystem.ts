import { open, lstat } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { scanFileSourceTree } from "repository/repository/authoring/sourceTree";
import { convertCollectionSourcesToV2 } from "repository/repository/sources/conversion/blocDocuments";
import { SOURCE_SNAPSHOT_RECORD_BYTES } from "../bounds";

/** Streaming offline conversion exports. Never writes the immutable source archive. */
export async function* convertedRepositorySourceSnapshots(root: string) {
    const directory = join(root, "source-snapshots");
    const metadata = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    if (!metadata) {
        return;
    }
    if (!metadata.isDirectory()) {
        throw new Error("COLLECTIONS_MIGRATION_SOURCE_PATH");
    }
    for (const file of await scanFileSourceTree(directory)) {
        // A crash can leave an uncommitted durable-write temporary file beside the archive.
        if (
            /^[a-zA-Z0-9][a-zA-Z0-9.-]*\/[a-z][a-z0-9-]*\/[a-zA-Z0-9][a-zA-Z0-9.+-]*\.json\.[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.tmp$/.test(
                file.relativePath,
            )
        ) {
            continue;
        }
        if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]*\/[a-z][a-z0-9-]*\/[a-zA-Z0-9][a-zA-Z0-9.+-]*\.json$/.test(file.relativePath)) {
            throw new Error("COLLECTIONS_MIGRATION_SOURCE_PATH");
        }
        const handle = await open(file.absolutePath, constants.O_RDONLY | constants.O_NOFOLLOW);
        let bytes: Buffer;
        try {
            const info = await handle.stat();
            if (!info.isFile() || info.size > SOURCE_SNAPSHOT_RECORD_BYTES) {
                throw new Error("COLLECTIONS_MIGRATION_SOURCE_LIMIT");
            }
            bytes = Buffer.alloc(SOURCE_SNAPSHOT_RECORD_BYTES + 1);
            let offset = 0;
            while (offset < bytes.length) {
                const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, null);
                if (!bytesRead) {
                    break;
                }
                offset += bytesRead;
            }
            if (offset > SOURCE_SNAPSHOT_RECORD_BYTES) {
                throw new Error("COLLECTIONS_MIGRATION_SOURCE_LIMIT");
            }
            bytes = bytes.subarray(0, offset);
        } finally {
            await handle.close();
        }
        const snapshot = parseStrictJson(bytes, SOURCE_SNAPSHOT_RECORD_BYTES, 32) as Record<string, unknown>;
        if (
            !snapshot ||
            typeof snapshot.sourceJson !== "string" ||
            typeof snapshot.releaseDigest !== "string" ||
            !/^sha256:[a-f0-9]{64}$/.test(snapshot.releaseDigest)
        ) {
            throw new Error("COLLECTIONS_MIGRATION_SOURCE_INVALID");
        }
        const result = convertCollectionSourcesToV2(snapshot.sourceJson);
        if (!result.changed) {
            continue;
        }
        yield {
            path: file.relativePath,
            sourceHash: createHash("sha256").update(bytes).digest("hex"),
            releaseDigest: snapshot.releaseDigest,
            conversion: result,
        };
    }
}

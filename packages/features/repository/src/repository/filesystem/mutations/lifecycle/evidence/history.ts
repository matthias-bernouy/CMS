import { opendir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { canonicalIJsonBytes, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { sha256Digest } from "@bernouy/binary-media";
import type { CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import { verifyStoredCollectionReleaseJson } from "repository/collections/core/admission/collectionArtifact";
import { DEFAULT_COLLECTION_LIMITS } from "repository/collections/core/limits";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { assertCoordinate } from "../state";
import { CollectionLifecycleStorage } from "../storage";
import type { CollectionCoordinate } from "../state";
import { historyDirectory, historyEnvelopeSchema, retainPublicationHistory } from "./projection";

const MAX_BYTES = 16 * 1024 * 1024;
/** These projections are compatibility evidence, never admitted releases or downloadable artifacts. */
export async function readPublicationHistory(
    root: string,
    coordinate: CollectionCoordinate,
): Promise<CollectionRelease[]> {
    const state = await new CollectionLifecycleStorage(root).read(coordinate);
    const directory = await opendir(historyDirectory(root, coordinate)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    const history: CollectionRelease[] = [];
    const digests = new Map<string, string>();
    let bytes = 0;
    if (directory) {
        for await (const entry of directory) {
            if (!entry.isFile() || !entry.name.endsWith(".json")) {
                continue;
            }
            const path = join(directory.path, entry.name);
            const size = (await stat(path)).size;
            bytes += size;
            if (size > MAX_BYTES || bytes > 64 * 1024 * 1024 || history.length >= 10000) {
                throw new Error("Collection publication history exceeds its bounds");
            }
            const envelope = historyEnvelopeSchema.parse(parseStrictJson(await readFile(path), MAX_BYTES, 64));
            const release = envelope.release;
            assertCoordinate(release);
            if (
                release.publisherId !== coordinate.publisherId ||
                release.collectionId !== coordinate.collectionId ||
                entry.name !== `${release.version}.json` ||
                (await sha256Digest(canonicalIJsonBytes(release))) !== envelope.digest
            ) {
                throw new Error("Collection publication history identity mismatch");
            }
            digests.set(release.version, envelope.releaseDigest);
            // The sealed contract-only projection deliberately lacks executable release implementations.
            history.push(release as unknown as CollectionRelease);
        }
    }
    for (const [version, archive] of Object.entries(state?.versions ?? {})) {
        if (archive.status === "deleted" && digests.get(version) !== archive.digest) {
            throw new Error("Required deleted collection compatibility history is missing or inconsistent");
        }
    }
    return history;
}

/** At most one version's compatibility projection is written before that version's bytes are removed. */
export async function retainPurgeHistory(
    root: string,
    coordinate: CollectionCoordinate & { version: string },
    digest: string,
    artifact?: { release: CollectionRelease; digest: string },
) {
    assertCoordinate(coordinate);
    if (!artifact) {
        const path = join(
            root,
            "releases",
            coordinate.publisherId,
            resourceName(coordinate.collectionId),
            `${coordinate.version}.json`,
        );
        const metadata = await stat(path).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") {
                return null;
            }
            throw error;
        });
        if (metadata) {
            if (!metadata.isFile() || metadata.size > DEFAULT_COLLECTION_LIMITS.maxDocumentBytes) {
                throw new Error("Invalid purging release metadata");
            }
            artifact = await verifyStoredCollectionReleaseJson(await readFile(path), digest);
        }
    }
    if (artifact) {
        if (
            artifact.digest !== digest ||
            artifact.release.collectionId !== coordinate.collectionId ||
            artifact.release.publisherId !== coordinate.publisherId ||
            artifact.release.version !== coordinate.version
        ) {
            throw new Error("Purging release identity changed");
        }
        await retainPublicationHistory(root, artifact.release, digest);
        return;
    }
    // A previous cleanup attempt may already have removed the release marker.
    const path = join(historyDirectory(root, coordinate), `${coordinate.version}.json`);
    const metadata = await stat(path);
    if (!metadata.isFile() || metadata.size > MAX_BYTES) {
        throw new Error("Invalid purging publication history");
    }
    const envelope = historyEnvelopeSchema.parse(parseStrictJson(await readFile(path), MAX_BYTES, 64));
    if (
        envelope.releaseDigest !== digest ||
        envelope.release.collectionId !== coordinate.collectionId ||
        envelope.release.publisherId !== coordinate.publisherId ||
        envelope.release.version !== coordinate.version ||
        (await sha256Digest(canonicalIJsonBytes(envelope.release))) !== envelope.digest
    ) {
        throw new Error("Required purging compatibility history is missing or inconsistent");
    }
}

import type { LocalCollectionRepository } from "@bernouy/repository/repository/filesystem";
import { LocalArtifactFiles } from "@bernouy/repository/repository/filesystem";
import type { RemoteCoordinate } from "@bernouy/repository/repository/publication";

export async function inferLocalCoordinate(
    root: string,
    coordinate: Omit<RemoteCoordinate, "kind">,
    collections: LocalCollectionRepository,
): Promise<RemoteCoordinate> {
    const files = new LocalArtifactFiles(root);
    const { publisherId, id, version } = coordinate;
    const [collection, workflow, source] = await Promise.all([
        collections.getMetadata(publisherId, id, version),
        files.get("workflows", publisherId, id, version),
        files.get("sources", publisherId, id, version),
    ]);
    const candidates: RemoteCoordinate[] = [];
    if (source) {
        candidates.push({ publisherId, id, version, kind: "source" });
    }
    if (collection) {
        candidates.push({ publisherId, id, version, kind: "collection" });
    }
    if (workflow) {
        candidates.push({ publisherId, id, version, kind: "workflow" });
    }
    if (candidates.length !== 1) {
        throw new Error(
            candidates.length
                ? "Ambiguous local release: add source, collection or workflow before the coordinate."
                : "Local release not found. Prepare it with ulvia release before pushing.",
        );
    }
    return candidates[0]!;
}

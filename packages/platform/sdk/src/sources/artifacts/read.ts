import { verifyStoredSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { parseSourceArtifact } from "./protocol";

/** Verify bounded shipped Source metadata in exact ancestor order without generating another artifact kind. */
export async function readSourceArtifact(value: unknown) {
    const artifact = parseSourceArtifact(value);
    const sources: AdmittedSourceRelease[] = [];
    const coordinates = new Set<string>();
    const reader = {
        get: async (id: string, version: string) =>
            sources.find(({ release }) => release.sourceId === id && release.version === version) ?? null,
    };
    for (const metadata of artifact.sources) {
        const source = await verifyStoredSourceReleaseJson(metadata.canonicalJson, metadata.digest, reader);
        const key = `${source.release.sourceId}@${source.release.version}`;
        if (coordinates.has(key)) {
            throw new TypeError("Duplicate runtime source coordinate");
        }
        coordinates.add(key);
        sources.push(source);
    }
    return { artifact, sources };
}

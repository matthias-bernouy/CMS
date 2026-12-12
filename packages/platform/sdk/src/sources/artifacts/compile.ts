import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { CompiledImplementations } from "ulvia-sdk/interfaces/providers";
import { providerPlan } from "ulvia-sdk/compiler/plan";
import type { SourceImplementationArtifact } from "./interfaces";

export function createSourceImplementationArtifact<Dependencies>(
    build: CompiledImplementations<Dependencies>,
    sources: readonly AdmittedSourceRelease[],
): SourceImplementationArtifact {
    providerPlan(build);
    const coordinates = new Set<string>();
    for (const source of sources) {
        const key = `${source.release.sourceId}@${source.release.version}`;
        if (coordinates.has(key)) {
            throw new TypeError("Duplicate source runtime coordinate");
        }
        coordinates.add(key);
        const api = sourceExecutionProjection(source).api;
        if (!build.contracts.some(({ digest }) => digest === api.digest)) {
            throw new TypeError("Source runtime metadata differs from its code-owned API build");
        }
    }
    return deepFreeze({
        kind: "ulvia-sdk-source-runtime/v1",
        sources: sources.map(({ canonicalJson, digest }) => ({ canonicalJson, digest })),
        implementations: build.implementations.map(({ contractId: sourceId, digest: apiDigest, ...claims }) => {
            const source = sources.find(
                ({ release }) => release.sourceId === sourceId && release.version === claims.version,
            );
            if (!source || !source.release.connection || sourceExecutionProjection(source).api.digest !== apiDigest) {
                throw new TypeError("Executable source is missing its exact declaration or connection policy");
            }
            return { ...claims, sourceId, sourceDigest: source.digest, apiDigest };
        }),
    });
}

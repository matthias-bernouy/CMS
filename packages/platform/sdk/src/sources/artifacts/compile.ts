import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { CompiledImplementations } from "ulvia-sdk/interfaces/providers";
import { providerPlan } from "ulvia-sdk/compiler/plan";
import type { SourceImplementationArtifact } from "./interfaces";

export async function createSourceImplementationArtifact<Dependencies>(
    build: CompiledImplementations<Dependencies>,
    sources: readonly AdmittedSourceRelease[],
): Promise<SourceImplementationArtifact> {
    providerPlan(build);
    const capturedSources = [...sources];
    const capturedClaims = structuredClone(build.implementations);
    const apiDigests = new Set(build.contracts.map(({ digest }) => digest));
    const coordinates = new Set<string>();
    for (const source of capturedSources) {
        const key = `${source.release.sourceId}@${source.release.version}`;
        if (coordinates.has(key)) {
            throw new TypeError("Duplicate source runtime coordinate");
        }
        coordinates.add(key);
        const api = (await sourceExecutionProjection(source)).api;
        if (!apiDigests.has(api.digest)) {
            throw new TypeError("Source runtime metadata differs from its code-owned API build");
        }
    }
    return deepFreeze({
        kind: "ulvia-sdk-source-runtime/v1" as const,
        sources: capturedSources.map(({ canonicalJson, digest }) => ({ canonicalJson, digest })),
        implementations: await Promise.all(
            capturedClaims.map(async ({ contractId: sourceId, digest: apiDigest, ...claims }) => {
                const source = capturedSources.find(
                    ({ release }) => release.sourceId === sourceId && release.version === claims.version,
                );
                if (
                    !source ||
                    !source.release.connection ||
                    (await sourceExecutionProjection(source)).api.digest !== apiDigest
                ) {
                    throw new TypeError("Executable source is missing its exact declaration or connection policy");
                }
                return { ...claims, sourceId, sourceDigest: source.digest, apiDigest };
            }),
        ),
    });
}

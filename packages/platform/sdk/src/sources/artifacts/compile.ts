import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection, sourceDelegationFromExecution } from "@bernouy/ulvia-sources/execution";
import type { CompiledImplementations } from "ulvia-sdk/interfaces/providers";
import { providerPlan } from "ulvia-sdk/compiler/plan";
import type { SourceImplementationArtifact } from "./interfaces";
import type { CompiledSource, CompiledSourceInventory } from "../interfaces";
import { sourceBuild, assertSourceInventory } from "../plan";
import { parseSourceArtifact } from "./protocol";

/** A native inventory shares metadata without merging the Sources' executable identities. */
export function createSourceInventoryArtifact<Dependencies>(
    inventory: CompiledSourceInventory<Dependencies>,
): SourceImplementationArtifact {
    assertSourceInventory(inventory);
    return deepFreeze(
        parseSourceArtifact({
            kind: "ulvia-sdk-source-runtime/v1",
            sources: inventory.sources.map(({ canonicalJson, digest }) => ({ canonicalJson, digest })),
            implementations: inventory.implementations.map((build) => sourceBuild(build).claim),
        }),
    );
}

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
    const artifact: SourceImplementationArtifact = {
        kind: "ulvia-sdk-source-runtime/v1" as const,
        sources: capturedSources.map(({ canonicalJson, digest }) => ({ canonicalJson, digest })),
        implementations: await Promise.all(
            capturedClaims.map(async ({ contractId: sourceId, digest: apiDigest, requires, delegation, ...claims }) => {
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
                return {
                    ...claims,
                    sourceId,
                    sourceDigest: source.digest,
                    requires: requires.map(({ contractId: sourceId, ...entry }) => ({ ...entry, sourceId })),
                    ...(delegation ? { delegation: sourceDelegationFromExecution(delegation) } : {}),
                };
            }),
        ),
    };
    parseSourceArtifact(artifact);
    return deepFreeze(artifact);
}

/** Preserve exact ancestor order without exposing the SDK's internal execution plan. */
export function createSourceArtifact<Dependencies>(
    build: CompiledSource<Dependencies>,
): Promise<SourceImplementationArtifact> {
    const execution = sourceBuild(build);
    const inventory = new Map(
        [...build.dependencies, build.source].map((source) => [
            `${source.release.sourceId}\0${source.release.version}`,
            source,
        ]),
    );
    const ordered: AdmittedSourceRelease[] = [];
    const active = new Set<string>();
    const visited = new Set<string>();
    function visit(source: AdmittedSourceRelease): void {
        const key = `${source.release.sourceId}\0${source.release.version}`;
        if (visited.has(key)) {
            return;
        }
        if (active.has(key) || active.size >= 24) {
            throw new TypeError("Source artifact lineage exceeds its bound or contains a cycle");
        }
        active.add(key);
        const pin = source.release.extends;
        if (pin) {
            const parent = inventory.get(`${pin.sourceId}\0${pin.version}`);
            if (!parent || parent.digest !== pin.digest) {
                throw new TypeError("Source artifact is missing an exact ancestor");
            }
            visit(parent);
        }
        active.delete(key);
        visited.add(key);
        ordered.push(source);
    }
    for (const source of inventory.values()) {
        visit(source);
    }
    return Promise.resolve(
        deepFreeze(
            parseSourceArtifact({
                kind: "ulvia-sdk-source-runtime/v1",
                sources: ordered.map(({ canonicalJson, digest }) => ({ canonicalJson, digest })),
                implementations: [execution.claim],
            }),
        ),
    );
}

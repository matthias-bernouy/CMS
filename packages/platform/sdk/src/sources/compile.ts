import {
    sourceExecutionProjection,
    verifySourceReferences,
    normalizeSourceRequirements,
    normalizeSourceDelegation,
} from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { retainSourceBuild } from "./plan";
import { admitSourceRelease, sourceHostname } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { compileImplementations } from "ulvia-sdk/compiler/implementations";
import { compileContracts } from "ulvia-sdk/compiler/contracts";
import { compileSchema } from "ulvia-sdk/schema/compile";
import { sourceFeature } from "./feature";
import type { SourceDefinition, SourceImplementation, CompiledSource } from "./interfaces";

export async function compileSource<Dependencies>(
    binding: SourceImplementation<Dependencies>,
    dependencies: readonly SourceDefinition[] = [],
): Promise<CompiledSource<Dependencies>> {
    const definition = binding.source;
    if (!definition.connection) {
        throw new TypeError("Executable sources require an explicit connection policy");
    }
    const coordinate = { sourceId: definition.sourceId, version: definition.version };
    const executionPromise = compileImplementations(
        [binding.implementation],
        dependencies.map((source) => sourceFeature(source)),
    );
    const [execution, sources] = await Promise.all([
        executionPromise,
        compileSourceDescriptions([definition, ...dependencies]),
    ]);
    const source = sources.find(
        ({ release }) => release.sourceId === coordinate.sourceId && release.version === coordinate.version,
    )!;
    const claim = execution.implementations[0]!;
    const requirements = normalizeSourceRequirements(
        claim.requires.map(({ contractId: sourceId, ...entry }) => ({ ...entry, sourceId })),
    );
    if (
        claim.contractId !== coordinate.sourceId ||
        claim.version !== coordinate.version ||
        sourceExecutionProjection(source).api.digest !== claim.digest ||
        canonicalizeIJson(source.release.requires) !== canonicalizeIJson(requirements) ||
        canonicalizeIJson(source.release.delegation ?? null) !==
            canonicalizeIJson(normalizeSourceDelegation(claim.delegation) ?? null)
    ) {
        throw new TypeError("Source declaration disagrees with its code-owned implementation");
    }
    await verifySourceReferences(source, sources);
    const build = Object.freeze({
        source,
        dependencies: Object.freeze(sources.filter((entry) => entry !== source)),
    }) as CompiledSource<Dependencies>;
    retainSourceBuild(build, execution);
    return build;
}

/** Ancestors precede children; no publication, installation or executor runs during compilation. */
export async function compileSourceDescriptions(
    definitions: readonly SourceDefinition[],
): Promise<AdmittedSourceRelease[]> {
    const ordered: SourceDefinition[] = [];
    const visiting = new Set<SourceDefinition>();
    const visited = new Set<SourceDefinition>();
    function visit(source: SourceDefinition): void {
        if (visiting.has(source) || visiting.size >= 24) {
            throw new TypeError("Cyclic or oversized source lineage");
        }
        if (visited.has(source)) {
            return;
        }
        visiting.add(source);
        if (source.extends) {
            visit(source.extends);
        }
        visiting.delete(source);
        visited.add(source);
        ordered.push(source);
    }
    definitions.forEach(visit);
    const snapshots = ordered.map((source) => ({
        coordinate: { sourceId: source.sourceId, version: source.version },
        parent: source.extends ? { sourceId: source.extends.sourceId, version: source.extends.version } : null,
        metadata: structuredClone({
            sourceId: source.sourceId,
            ...(source.hostname ? { hostname: source.hostname } : {}),
            publishedAt: source.publishedAt,
            requires: source.requires,
            ...(source.delegation ? { delegation: source.delegation } : {}),
            ...(source.connection
                ? {
                      connection: {
                          ...source.connection,
                          configuration: compileSchema(source.connection.configuration, "$.connection.configuration"),
                      },
                  }
                : {}),
        }),
    }));
    const contracts = await compileContracts(ordered.map((source) => sourceFeature(source)));
    const admitted: AdmittedSourceRelease[] = [];
    const reader = {
        get: async (id: string, version: string) =>
            admitted.find(({ release }) => release.sourceId === id && release.version === version) ?? null,
    };
    for (const { coordinate, parent: parentPin, metadata } of snapshots) {
        const api = contracts.find(
            ({ release }) => release.contractId === coordinate.sourceId && release.version === coordinate.version,
        )!;
        const { contractId: _id, kind: _kind, protocol: _protocol, extends: _parent, ...fields } = api.release;
        const parent = parentPin ? await reader.get(parentPin.sourceId, parentPin.version) : null;
        admitted.push(
            await admitSourceRelease(
                {
                    ...fields,
                    ...metadata,
                    kind: "source",
                    protocol: "ulvia-source/v1",
                    hostname: metadata.hostname ?? (await sourceHostname(coordinate.sourceId)),
                    ...(parent
                        ? {
                              extends: {
                                  sourceId: parent.release.sourceId,
                                  version: parent.release.version,
                                  digest: parent.digest,
                              },
                          }
                        : {}),
                },
                reader,
                [...(api.fixtureAssets ?? []), ...(api.documentationAssets ?? [])],
            ),
        );
    }
    return admitted;
}

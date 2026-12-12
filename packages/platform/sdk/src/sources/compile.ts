import { admitProviderManifest } from "@bernouy/ulvia-sources/execution";
import { buildCatalogue } from "ulvia-sdk/compiler/catalogue";
import { providerPlan, storeProviderPlan } from "ulvia-sdk/compiler/plan";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { retainSourceBuild } from "./plan";
import { admitSourceRelease, sourceHostname } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { compileProvider } from "ulvia-sdk/compiler/providers";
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
    const { configuration, ...metadata } = definition.connection;
    const coordinate = { sourceId: definition.sourceId, version: definition.version };
    const executionPromise = compileProvider({
        ...structuredClone(metadata),
        configuration,
        providerId: definition.sourceId,
        name: definition.name,
        version: definition.version,
        provenance: { publisherId: definition.publisherId, publishedAt: definition.publishedAt },
        requires: [],
        implementations: [binding.implementation],
        dependencies: dependencies.map((source) => sourceFeature(source)),
    });
    const [execution, sources] = await Promise.all([
        executionPromise,
        compileSourceDescriptions([definition, ...dependencies]),
    ]);
    const source = sources.find(
        ({ release }) => release.sourceId === coordinate.sourceId && release.version === coordinate.version,
    )!;
    const claim = execution.manifest.manifest.implementations[0]!;
    if (
        sourceExecutionProjection(source).api.digest !== claim.digest ||
        canonicalizeIJson(
            source.release.requires.map(({ sourceId: contractId, ...rest }) => ({ ...rest, contractId })),
        ) !== canonicalizeIJson(claim.requires)
    ) {
        throw new TypeError("Source declaration disagrees with its code-owned implementation");
    }
    const build = Object.freeze({
        source,
        dependencies: Object.freeze(sources.filter((entry) => entry !== source)),
    }) as CompiledSource<Dependencies>;
    const projected = sourceExecutionProjection(source).provider;
    if (!projected) {
        throw new TypeError("Executable Source projection is absent");
    }
    const linked = Object.freeze({
        ...execution,
        manifest: await admitProviderManifest(projected, buildCatalogue(execution.contracts)),
    });
    storeProviderPlan(linked, providerPlan(execution));
    retainSourceBuild(build, linked);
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

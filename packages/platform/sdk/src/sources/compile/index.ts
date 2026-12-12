import { compileSourceDescriptions } from "./descriptions";
export { compileSourceDescriptions } from "./descriptions";
import {
    sourceExecutionProjection,
    verifySourceReferences,
    normalizeSourceRequirements,
    normalizeSourceDelegation,
    sourceDelegationFromExecution,
} from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { retainSourceBuild } from "../plan";
import { captureImplementations } from "ulvia-sdk/compiler/implementations/capture";
import { linkImplementations } from "ulvia-sdk/compiler/implementations/link";
import type { SourceDefinition, SourceImplementation, CompiledSource } from "../interfaces";

export async function compileSource<Dependencies>(
    binding: SourceImplementation<Dependencies>,
    dependencies: readonly SourceDefinition[] = [],
): Promise<CompiledSource<Dependencies>> {
    const definition = binding.source;
    if (!definition.connection) {
        throw new TypeError("Executable sources require an explicit connection policy");
    }
    const coordinate = { sourceId: definition.sourceId, version: definition.version };
    const captured = captureImplementations([binding.implementation]);
    const sources = await compileSourceDescriptions([definition, ...dependencies]);
    const source = sources.find(
        ({ release }) => release.sourceId === coordinate.sourceId && release.version === coordinate.version,
    )!;
    await verifySourceReferences(source, sources);
    const execution = await linkImplementations(
        captured,
        await Promise.all(sources.map(async (source) => (await sourceExecutionProjection(source)).api)),
    );
    const claim = execution.implementations[0]!;
    const requirements = normalizeSourceRequirements(
        claim.requires.map(({ contractId: sourceId, ...entry }) => ({ ...entry, sourceId })),
    );
    if (
        claim.contractId !== coordinate.sourceId ||
        claim.version !== coordinate.version ||
        (await sourceExecutionProjection(source)).api.digest !== claim.digest ||
        canonicalizeIJson(source.release.requires) !== canonicalizeIJson(requirements) ||
        canonicalizeIJson(source.release.delegation ?? null) !==
            canonicalizeIJson(normalizeSourceDelegation(sourceDelegationFromExecution(claim.delegation)) ?? null)
    ) {
        throw new TypeError("Source declaration disagrees with its code-owned implementation");
    }
    const build = Object.freeze({
        source,
        dependencies: Object.freeze(sources.filter((entry) => entry !== source)),
    }) as CompiledSource<Dependencies>;
    retainSourceBuild(build, execution);
    return build;
}

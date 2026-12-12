import type { CompiledSource, SourceImplementation } from "../interfaces";
import { retainSourceBuild } from "../plan";
import { loadSourceBuild } from "./load";
import { normalizeSourceRequirements, normalizeSourceDelegation } from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Load the shipped artifact without filesystem scanning or Zod schema compilation. */
export async function loadSource<Dependencies>(
    binding: SourceImplementation<Dependencies>,
    artifact: unknown,
): Promise<CompiledSource<Dependencies>> {
    const { sourceId, version, connection } = binding.source;
    if (!connection) {
        throw new TypeError("Executable Sources require an explicit connection policy");
    }
    const policy = canonicalizeIJson({
        requires: normalizeSourceRequirements(binding.source.requires),
        delegation: normalizeSourceDelegation(binding.source.delegation) ?? null,
    });
    const { build: execution, sources } = await loadSourceBuild([binding.implementation], artifact);
    const source = sources.find((entry) => entry.release.sourceId === sourceId && entry.release.version === version);
    if (!source?.release.connection || execution.implementations.length !== 1) {
        throw new TypeError("Source artifact must contain the exact executable Source");
    }
    if (
        canonicalizeIJson({ requires: source.release.requires, delegation: source.release.delegation ?? null }) !==
        policy
    ) {
        throw new TypeError("Source runtime declaration differs from code-owned policy");
    }
    const build = Object.freeze({
        source,
        dependencies: Object.freeze(sources.filter((entry) => entry !== source)),
    }) as CompiledSource<Dependencies>;
    retainSourceBuild(build, execution);
    return build;
}

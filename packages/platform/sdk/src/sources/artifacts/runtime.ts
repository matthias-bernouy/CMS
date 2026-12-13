import type { CompiledSource, SourceImplementation } from "../interfaces";
import { retainSourceBuild } from "../plan";
import { readSourceArtifact } from "./read";
import { captureImplementations } from "ulvia-sdk/compiler/implementations/capture";
import { linkSource } from "../compile/link";
import { verifySourceReferences } from "@bernouy/ulvia-sources/execution";
import { normalizeSourceRequirements, normalizeSourceDelegation } from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Load the shipped artifact without filesystem scanning or Zod schema compilation. */
export async function loadSource<Dependencies>(
    binding: SourceImplementation<Dependencies>,
    artifact: unknown,
): Promise<CompiledSource<Dependencies>> {
    const { sourceId, version, connection } = binding.source;
    const captured = captureImplementations([binding.implementation]);
    if (captured[0]!.contractId !== sourceId || captured[0]!.version !== version) {
        throw new TypeError("Source declaration disagrees with its code-owned implementation identity");
    }
    if (!connection) {
        throw new TypeError("Executable Sources require an explicit connection policy");
    }
    const policy = canonicalizeIJson({
        requires: normalizeSourceRequirements(binding.source.requires),
        delegation: normalizeSourceDelegation(binding.source.delegation) ?? null,
    });
    const { artifact: admitted, sources } = await readSourceArtifact(artifact);
    const source = sources.find((entry) => entry.release.sourceId === sourceId && entry.release.version === version);
    const claim = admitted.implementations[0];
    if (
        !source?.release.connection ||
        admitted.implementations.length !== 1 ||
        !claim ||
        claim.sourceId !== sourceId ||
        claim.version !== version ||
        claim.sourceDigest !== source.digest
    ) {
        throw new TypeError("Source artifact must contain the exact executable Source");
    }
    const execution = await linkSource(captured[0]!, sources);
    if (
        canonicalizeIJson({ requires: source.release.requires, delegation: source.release.delegation ?? null }) !==
        policy
    ) {
        throw new TypeError("Source runtime declaration differs from code-owned policy");
    }
    if (canonicalizeIJson(claim) !== canonicalizeIJson(execution.claim)) {
        throw new TypeError("Source runtime claims differ from captured executable support");
    }
    await verifySourceReferences(source, sources);
    const build = Object.freeze({
        source,
        dependencies: Object.freeze(sources.filter((entry) => entry !== source)),
    }) as CompiledSource<Dependencies>;
    retainSourceBuild(build, execution);
    return build;
}

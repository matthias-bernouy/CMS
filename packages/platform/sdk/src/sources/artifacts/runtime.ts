import type { CompiledSource, SourceImplementation, CompiledSourceInventory } from "../interfaces";
import { retainSourceBuild, retainSourceInventory } from "../plan";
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
    return (await loadSources([binding], artifact)).implementations[0]!;
}

/** Verify one shared code-owned inventory, without creating handlers or merging runtime scopes. */
export async function loadSources<Dependencies>(
    bindings: readonly SourceImplementation<Dependencies>[],
    artifact: unknown,
): Promise<CompiledSourceInventory<Dependencies>> {
    if (!bindings.length) {
        throw new TypeError("A Source implementation inventory must not be empty");
    }
    const captured = captureImplementations(bindings.map(({ implementation }) => implementation));
    const seen = new Set<string>();
    const roots = bindings.map(({ source }, index) => {
        const { sourceId, version, connection } = source;
        const key = `${sourceId}\0${version}`;
        if (captured[index]!.contractId !== sourceId || captured[index]!.version !== version) {
            throw new TypeError("Source declaration disagrees with its code-owned implementation identity");
        }
        if (!connection || seen.has(key)) {
            throw new TypeError("Executable Sources require unique coordinates and an explicit connection policy");
        }
        seen.add(key);
        return {
            sourceId,
            version,
            policy: canonicalizeIJson({
                requires: normalizeSourceRequirements(source.requires),
                delegation: normalizeSourceDelegation(source.delegation) ?? null,
            }),
        };
    });
    const { artifact: admitted, sources } = await readSourceArtifact(artifact);
    if (admitted.implementations.length !== roots.length) {
        throw new TypeError("Source artifact must contain the exact executable Source inventory");
    }
    const builds: CompiledSource<Dependencies>[] = [];
    for (const [index, { sourceId, version, policy }] of roots.entries()) {
        const source = sources.find(
            (entry) => entry.release.sourceId === sourceId && entry.release.version === version,
        );
        const claim = admitted.implementations[index];
        if (
            !source?.release.connection ||
            !claim ||
            claim.sourceId !== sourceId ||
            claim.version !== version ||
            claim.sourceDigest !== source.digest
        ) {
            throw new TypeError("Source artifact must contain the exact executable Source");
        }
        const execution = await linkSource(captured[index]!, sources);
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
        builds.push(build);
    }
    const inventory = Object.freeze({
        sources: Object.freeze(sources),
        implementations: Object.freeze(builds),
    }) as CompiledSourceInventory<Dependencies>;
    retainSourceInventory(inventory);
    return inventory;
}

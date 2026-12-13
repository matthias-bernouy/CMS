import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import {
    sourceExecutionProjection,
    verifySourceReferences,
    normalizeSourceRequirements,
    normalizeSourceDelegation,
    sourceDelegationToExecution,
} from "@bernouy/ulvia-sources/execution";
import type { ContractImplementation, CompiledImplementations } from "ulvia-sdk/interfaces/providers";
import { captureImplementations } from "ulvia-sdk/compiler/implementations/capture";
import { linkImplementations } from "ulvia-sdk/compiler/implementations/link";
import { readSourceArtifact } from "./read";

/** Temporary aggregate-host adapter. Native loadSource uses readSourceArtifact and linkSource directly. */
async function loadProjectedSourceBuild<Dependencies>(
    implementations: readonly ContractImplementation<Dependencies>[],
    value: unknown,
) {
    const captured = captureImplementations(implementations);
    const { artifact, sources } = await readSourceArtifact(value);
    const build = await linkImplementations(
        captured,
        await Promise.all(sources.map(async (source) => (await sourceExecutionProjection(source)).api)),
    );
    const claims = await Promise.all(
        artifact.implementations.map(async ({ sourceId: contractId, sourceDigest, ...claim }) => {
            const source = sources.find(
                ({ release }) => release.sourceId === contractId && release.version === claim.version,
            );
            if (!source || !source.release.connection || source.digest !== sourceDigest) {
                throw new TypeError("Source runtime claims do not match exact verified declarations");
            }
            const required = normalizeSourceRequirements(claim.requires);
            for (const requirement of required) {
                const declared = source.release.requires.find(
                    (entry) =>
                        entry.sourceId === requirement.sourceId && entry.capabilityId === requirement.capabilityId,
                );
                if (!declared || canonicalizeIJson(declared) !== canonicalizeIJson(requirement)) {
                    throw new TypeError("Source runtime dependency policy differs from captured code");
                }
            }
            if (
                canonicalizeIJson(source.release.delegation ?? null) !==
                canonicalizeIJson(normalizeSourceDelegation(claim.delegation) ?? null)
            ) {
                throw new TypeError("Source runtime delegation policy differs from captured code");
            }
            await verifySourceReferences(source, sources);
            const { requires, delegation, ...identity } = claim;
            const digest = (await sourceExecutionProjection(source)).api.digest;
            return {
                ...identity,
                contractId,
                digest,
                requires: requires.map(({ sourceId: contractId, ...entry }) => ({ ...entry, contractId })),
                ...(delegation ? { delegation: sourceDelegationToExecution(delegation) } : {}),
            };
        }),
    );
    if (canonicalizeIJson(claims) !== canonicalizeIJson(build.implementations)) {
        throw new TypeError("Source runtime claims differ from captured executable support");
    }
    return { build, sources };
}

/** Attach code-owned metadata; installed catalogue objects cannot supply executable support. */
export async function loadSourceImplementations<Dependencies>(
    implementations: readonly ContractImplementation<Dependencies>[],
    value: unknown,
): Promise<CompiledImplementations<Dependencies>> {
    return (await loadProjectedSourceBuild(implementations, value)).build;
}

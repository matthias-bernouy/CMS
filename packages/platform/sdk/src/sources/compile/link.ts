import { resolveSource } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import {
    normalizeSourceRequirements,
    normalizeSourceDelegation,
    sourceDelegationFromExecution,
} from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { CapturedImplementation } from "ulvia-sdk/compiler/implementations/capture";
import { assertCapturedLineage } from "ulvia-sdk/compiler/implementations/lineage";
import type { RuntimeCapabilityPlan } from "ulvia-sdk/compiler/plan";
import type { SourceRuntimeBuild } from "../plan";

/** Link captured executors directly to exact Source descriptions; no Contract/Provider admission occurs. */
export async function linkSource<Dependencies>(
    captured: CapturedImplementation<Dependencies>,
    sources: readonly AdmittedSourceRelease[],
): Promise<SourceRuntimeBuild<Dependencies>> {
    const source = sources.find(
        ({ release }) => release.sourceId === captured.contractId && release.version === captured.version,
    );
    if (!source?.release.connection) {
        throw new TypeError("Executable Source is missing its exact declaration or connection policy");
    }
    const view = await resolveSource(
        {
            get: async (id, version) =>
                sources.find(({ release }) => release.sourceId === id && release.version === version) ?? null,
        },
        source,
    );
    assertCapturedLineage(
        captured.lineage,
        view.lineage.map(({ release }) => release),
        (release) => release.sourceId,
    );
    const requires = captured.requires.map(({ contractId: sourceId, ...entry }) => ({ ...entry, sourceId }));
    const delegation = sourceDelegationFromExecution(captured.delegation);
    if (canonicalizeIJson(normalizeSourceRequirements(requires)) !== canonicalizeIJson(source.release.requires)) {
        throw new TypeError("Source runtime dependency policy differs from captured code");
    }
    if (
        canonicalizeIJson(normalizeSourceDelegation(delegation) ?? null) !==
        canonicalizeIJson(source.release.delegation ?? null)
    ) {
        throw new TypeError("Source runtime delegation policy differs from captured code");
    }
    const plan: RuntimeCapabilityPlan<Dependencies>[] = view.capabilities.map(({ definition: capability, owner }) => {
        const ownerIndex = view.lineage.findIndex(
            ({ release, digest }) => release.sourceId === owner.sourceId && digest === owner.digest,
        );
        const requests = view.lineage.slice(0, ownerIndex + 1).map(({ release, digest }) =>
            Object.freeze({
                contractId: release.sourceId,
                version: release.version,
                digest,
            }),
        );
        return Object.freeze({
            contractId: view.release.sourceId,
            version: view.release.version,
            requests: Object.freeze(requests),
            capability,
            defaultOperation: captured.defaultOperations.has(capability.id),
            source: captured.capabilities.get(capability.id)!,
            createHandler: captured.handlers[capability.id]!,
        });
    });
    return Object.freeze({
        view,
        plan: Object.freeze(plan),
        claim: deepFreeze({
            sourceId: view.release.sourceId,
            version: view.release.version,
            sourceDigest: view.digest,
            requires,
            ...(delegation ? { delegation } : {}),
        }),
    });
}

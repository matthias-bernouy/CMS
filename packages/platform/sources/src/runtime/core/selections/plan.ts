import type { SourceScope } from "../../interfaces/SourceState";
import type { SourceSelectionContext, SourceSelectionPlan } from "../../interfaces/SourceSelectionPlan";
import { deepFreeze, canonicalizeIJson } from "ulvia-sources/language/exports/protocol";
import { parseSourceSelections, captureSourceInstallations } from "./parse";
import { parseSourceCapabilityGrants } from "./grants";
import { resolveSourceSelections } from "./resolution";
import { sourceSelectionDependencies } from "./dependencies";
import { sourceSelectionAuthority } from "./authority";

/** Pure native graph review: no publication, installation mutation, probing or implicit solving. */
export async function planSourceSelections(
    scope: SourceScope,
    value: unknown,
    context: SourceSelectionContext,
): Promise<SourceSelectionPlan> {
    const selections = parseSourceSelections(scope, value);
    const capturedScope = { instanceId: scope.instanceId, siteId: scope.siteId };
    const installations = captureSourceInstallations(capturedScope, context.installations);
    const grants = parseSourceCapabilityGrants(context.grants);
    const { nodes, aliases } = await resolveSourceSelections(selections, installations, context.sources);
    const dependencies = sourceSelectionDependencies(nodes, aliases);
    const plan = {
        format: "ulvia-source-selection-plan/v1" as const,
        ...capturedScope,
        selections,
        dependencies,
        authority: sourceSelectionAuthority(nodes, aliases, grants),
        structurallyValid: true as const,
        runtimeReadiness: "not-evaluated" as const,
    };
    if (new TextEncoder().encode(canonicalizeIJson(plan)).byteLength > 8 * 1024 * 1024) {
        throw new TypeError("Source selection review exceeds its 8 MiB result bound");
    }
    return deepFreeze(plan);
}

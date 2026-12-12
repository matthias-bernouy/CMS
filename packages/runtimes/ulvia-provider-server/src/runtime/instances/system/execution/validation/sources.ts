import type { SystemInstallationPlan } from "@bernouy/ulvia-provider";
import type { SourceCatalogue } from "@bernouy/repository/sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { ProviderExecutionSupport } from "./support";

/** No legacy inference: only explicit offline migration may create the first Source plan. */
export async function assertInstalledSources(
    plan: SystemInstallationPlan,
    catalogue: SourceCatalogue,
    support: ProviderExecutionSupport,
): Promise<void> {
    if (!support.sources.length) {
        // Explicit predecessor implementation matrices are used by offline recipes only.
        if (plan.format !== undefined || plan.sources !== undefined) {
            throw new Error("A predecessor matrix cannot authorize Source state");
        }
        return;
    }
    assertSourcePlanShape(plan, support);
    for (const pin of plan.sources!) {
        support.assertSource(pin, "persisted system plan");
        const source = await catalogue.get(pin.sourceId, pin.version);
        const api = source ? (await sourceExecutionProjection(source)).api : null;
        if (
            !source?.release.connection ||
            source.digest !== pin.digest ||
            !api ||
            !plan.contracts.some(
                (claim) =>
                    claim.contractId === pin.sourceId && claim.version === pin.version && claim.digest === api.digest,
            )
        ) {
            throw new Error("Exact Source admission disagrees with its installed execution projection");
        }
    }
}

/** Validate the persisted plan before a selection subset is projected from it. */
export function assertSourcePlanShape(plan: SystemInstallationPlan, support: ProviderExecutionSupport): void {
    if (
        plan.format !== "ulvia-source/v1" ||
        !plan.sources ||
        plan.sources.length !== plan.contracts.length ||
        new Set(plan.sources.map(({ sourceId }) => sourceId)).size !== plan.sources.length
    ) {
        throw new Error("Instance requires the explicit unified-sources migration");
    }
    for (const pin of plan.sources!) {
        support.assertSource(pin, "persisted system plan");
        if (!plan.contracts.some((claim) => claim.contractId === pin.sourceId && claim.version === pin.version)) {
            throw new Error("Source pin has no matching persisted execution claim");
        }
    }
}

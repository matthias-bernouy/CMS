import type { ResolvedSource } from "@bernouy/ulvia-sources";
import { capabilityBindings } from "@bernouy/ulvia-sources/language/bindings";
import { compileRoute } from "cms-gateway/provider/server/transport/routes";
import type { ProviderRoute } from "cms-gateway/provider/server/transport/routes";

/** Native metadata feeds the shared receiver directly. Private v1 dispatch labels do not imply Contract admission. */
export function compileSourceReceiverRoutes(view: ResolvedSource): readonly ProviderRoute[] {
    const routes: ProviderRoute[] = [];
    for (const [index, { release }] of view.lineage.entries()) {
        const owners = new Set(view.lineage.slice(index).map(({ release }) => release.sourceId));
        for (const { definition: capability, owner } of view.capabilities) {
            if (!owners.has(owner.sourceId)) {
                continue;
            }
            for (const binding of capabilityBindings(capability)) {
                if (binding.transport !== "http") {
                    continue;
                }
                routes.push(
                    Object.freeze({
                        ...compileRoute(release.sourceId, release.version, { ...capability, binding }, owner.sourceId),
                        ...(index ? { dispatchContractId: view.release.sourceId } : {}),
                    }),
                );
            }
        }
    }
    // Admission already checked effective HTTP routes across the complete exact Source lineage.
    return Object.freeze(routes);
}

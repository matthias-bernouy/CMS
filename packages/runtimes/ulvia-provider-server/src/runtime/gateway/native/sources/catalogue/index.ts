import type { InstallationServices } from "@bernouy/repository/features/installations";
import { InstallationError } from "@bernouy/repository/features/installations";
import type { CatalogueSourceRouteResolver } from "@bernouy/cms-gateway/source";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";

/** Public API metadata only; this read neither checks readiness nor creates execution authority. */
export function nativeSourceCapabilities(
    scope: SourceScope,
    metadata: Pick<CatalogueSourceRouteResolver, "describe">,
): NonNullable<InstallationServices["sourceCapabilities"]> {
    const describe = metadata.describe.bind(metadata);
    const realm = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
    return Object.freeze({
        async describe(sourceId) {
            const selected = await describe(realm, sourceId);
            if (!selected) {
                return { found: false, version: "", capabilities: [] };
            }
            if (selected.capabilities.length > 256) {
                throw new InstallationError("CORE_UNAVAILABLE");
            }
            return {
                found: true,
                version: selected.requested.version,
                capabilities: selected.capabilities.map(({ definition }) => ({
                    id: definition.id,
                    access: definition.access,
                    effect: definition.behavior.effect,
                    sensitive: definition.behavior.sensitive,
                    ...(definition.docs ? { docs: definition.docs } : {}),
                })),
            };
        },
    });
}

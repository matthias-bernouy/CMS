import { ValidatingContentRepository } from "@bernouy/content";
import { withInstalledCollections } from "@bernouy/repository/collections/content";
import { withSiteWriteFence } from "@bernouy/repository/upgrades";
import type { ProviderStores } from "../../stores/providerStores";
import type { CatalogueSourceRouteResolver } from "@bernouy/cms-gateway/source";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import {
    selectedSourceCapabilityResolver,
    selectedSourceSvgValidator,
} from "../../stores/selections/sourceCapabilities";
import { CMS_REPOSITORY_FENCED_MUTATIONS } from "../../stores/collections/siteWritePolicy";

/** The native receiver shares business persistence, not aggregate selection or Provider read models. */
export function nativeContentRepository(
    stores: ProviderStores,
    scope: SourceScope,
    metadata: Pick<CatalogueSourceRouteResolver, "describe">,
) {
    const validated = new ValidatingContentRepository(
        withInstalledCollections(stores.contentPersistence, stores.collections, scope.siteId),
        {
            resolveCapabilities: selectedSourceCapabilityResolver(scope, metadata),
            requireQueryCapabilityResolution: true,
            validateSvgCapabilities: selectedSourceSvgValidator(scope, metadata),
            requireSvgCapabilityResolution: true,
        },
    );
    return withSiteWriteFence(validated, stores.upgradeStorage, scope.siteId, CMS_REPOSITORY_FENCED_MUTATIONS, [
        "saveSiteBlocDraft",
    ]);
}

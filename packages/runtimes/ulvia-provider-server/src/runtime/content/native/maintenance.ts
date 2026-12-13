import { InMemoryCache } from "@bernouy/http-runner";
import { prepareMaintenancePage, PageCapabilityAnalyzer } from "@bernouy/content/public-delivery";
import { createContentReader } from "@bernouy/content/rendering";
import { satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import { resolveInstalledCollectionAssets } from "@bernouy/repository/collections/assets";
import { serveInstalledCollectionAsset } from "@bernouy/repository/collections/http";
import type { ProviderStores } from "../../stores/providerStores";
import type { createNativeSourceGateway } from "../../gateway/native/sources";
import { readCaptureFile } from "../captures/files";
import { resolveSvgSources } from "../delivery/inlineSvg";
import { publicSourceSvgReader } from "./svg";

/** Operator-owned preparation can read public resources only; it has no browser delegation or Source credential. */
export function configureNativeMaintenancePages(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    publicUrl: string,
) {
    const scope = gateway.scope;
    const assets = { siteId: scope.siteId, store: stores.collections };
    const svg = publicSourceSvgReader(gateway, gateway.invoker);
    stores.maintenancePages.configure(async (prefix, signal) =>
        prepareMaintenancePage(
            {
                publicUrl,
                content: createContentReader(stores.repo),
                cache: new InMemoryCache(),
                logger: stores.logger,
                resolveContributedAssets: (input) => resolveInstalledCollectionAssets(input, assets, ""),
                serveCollectionAsset: (request) => serveInstalledCollectionAsset(request, assets, ""),
                readCaptureResource: (path, signal) =>
                    readCaptureFile(
                        (capabilityId, input, signal) =>
                            gateway.invoker.invoke({
                                ...scope,
                                sourceId: "ulvia/cms.files",
                                capabilityId,
                                input,
                                actor: { kind: "anonymous" },
                                signal,
                            }),
                        path,
                        signal,
                    ),
                pageCapabilities: new PageCapabilityAnalyzer({
                    satisfiesVersionRange,
                    resolveCapability: async (sourceId, capabilityId) => {
                        const api = await gateway.routes.describe(scope, sourceId);
                        const capability = api?.capabilities.find(
                            ({ definition }) => definition.id === capabilityId,
                        )?.definition;
                        return capability && api ? { access: capability.access, version: api.requested.version } : null;
                    },
                }),
                resolveSvgSources: (sources) =>
                    resolveSvgSources(
                        {
                            cache: new InMemoryCache(),
                            assets,
                            readCapability: (request) => svg(new Request(request, { signal })),
                        },
                        sources,
                    ),
            },
            prefix,
            signal,
        ),
    );
}

import { ContentDelivery, PageCapabilityAnalyzer } from "@bernouy/content/public-delivery";
import { createContentReader } from "@bernouy/content/rendering";
import { satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import { resolveInstalledCollectionAssets } from "@bernouy/repository/collections/assets";
import {
    createInstalledCollectionDocumentHandler,
    serveInstalledCollectionAsset,
    collectionMaintenanceResponse,
} from "@bernouy/repository/collections/http";
import { nativeContentCaches } from "./cache";
import type { ContentServices } from "@bernouy/content/feature";
import type { ProviderCapabilityInvocationContext } from "@bernouy/ulvia-provider";
import type { ProviderStores } from "../../stores/providerStores";
import type { createNativeSourceGateway } from "../../gateway/native/sources";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import { createScopedSourceCaller } from "../../gateway/native/sources/caller";
import { createDescriptionCache } from "../delivery/descriptionCache";
import { contentPhaseObserver } from "../delivery/observe";
import { editorialPages } from "../delivery/editorialPages";
import { resolveSvgSources } from "../delivery/inlineSvg";
import { nativeSvgReader } from "./svg";
import { readCaptureFile } from "../captures/files";

/** Native Content uses the selected Source APIs and its own machine/delegated authority for every downstream call. */
export function createNativeContentDelivery(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    credentials: Pick<SourceCredentialStore, "state">,
    publicUrl: string,
): Pick<ContentServices, "publicDelivery" | "contentQuery"> & {
    captureDelivery(context: ProviderCapabilityInvocationContext): Pick<ContentDelivery, "captureDocument">;
} {
    const scope = gateway.scope;
    const caller = createScopedSourceCaller({
        scope,
        sourceId: "ulvia/cms.content",
        routes: gateway.routes,
        invoker: gateway.invoker,
        credentials,
    });
    const caches = nativeContentCaches();
    const revision = async () => {
        const head = await gateway.selections.current(scope);
        if (!head) {
            throw new Error("Native Source selections are unavailable");
        }
        return JSON.stringify([head.revision, head.stateDigest]);
    };
    const description = createDescriptionCache(revision);
    const analyzer = new PageCapabilityAnalyzer({ satisfiesVersionRange, resolveCapability: async () => null });
    const content = createContentReader(stores.repo);
    const assets = { siteId: scope.siteId, store: stores.collections };
    const document = createInstalledCollectionDocumentHandler(stores.collections, scope.siteId);
    const prepareDelivery = async (context: ProviderCapabilityInvocationContext) => {
        const cache = caches(await revision());
        return new ContentDelivery({
            content,
            cache,
            logger: stores.logger,
            publicUrl,
            observe: contentPhaseObserver(stores.logger),
            readResourceRevision: () => stores.upgradeStorage.readResourceRevision(scope.siteId),
            // Signed/public file URLs retain the same anonymous, data-specific Files authorization as browser reads.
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
            sitemapStore: stores.sitemapStore,
            editorialPages: editorialPages(stores.repo),
            resolveContributedAssets: (input) => resolveInstalledCollectionAssets(input, assets, ""),
            serveCollectionDocument: document,
            serveCollectionAsset: (request) => serveInstalledCollectionAsset(request, assets, ""),
            guard: async (request) =>
                (await stores.maintenancePages.resource(request)) ??
                (await collectionMaintenanceResponse(request, {
                    siteId: scope.siteId,
                    upgrades: stores.upgradeStorage,
                    basePath: "",
                    pageResponse: (request, active) => stores.maintenancePages.page(request, active.id),
                })),
            resolveSvgSources: (sources) =>
                resolveSvgSources(
                    { cache, assets, readCapability: nativeSvgReader(gateway, caller, context) },
                    sources,
                ),
            pageCapabilities: {
                requiredAccess: async (page) => {
                    const head = await revision();
                    return analyzer.requiredAccess(page, (sourceId) =>
                        description(sourceId, head, async () => {
                            const result = await caller.invoke(
                                context,
                                "ulvia/cms.installations",
                                "capabilities.describe",
                                { contractId: sourceId },
                                { authority: "source" },
                            );
                            if (result.kind !== "success" || !result.output || typeof result.output !== "object") {
                                throw new Error("Source capability description is unavailable");
                            }
                            const value = result.output as {
                                found: boolean;
                                version: string;
                                capabilities: { id: string; access: "public" | "authenticated" | "admin" }[];
                            };
                            if (value.found !== true && value.found !== false) {
                                throw new Error("Invalid Source capability description");
                            }
                            return value.found ? value : null;
                        }),
                    );
                },
            },
        });
    };
    return {
        publicDelivery: (context) => ({
            resolvePath: async (...args) => (await prepareDelivery(context)).resolvePath(...args),
        }),
        captureDelivery: (context) => ({
            captureDocument: async (...args) => (await prepareDelivery(context)).captureDocument(...args),
        }),
        contentQuery: async (context, sourceId, capabilityId, input) => {
            if (!context.sourceInvocation?.delegation) {
                return new Response(null, { status: 503 });
            }
            const api = await gateway.routes.describe(scope, sourceId);
            if (
                api?.capabilities.find(({ definition }) => definition.id === capabilityId)?.definition.behavior
                    .effect !== "query"
            ) {
                return new Response(null, { status: 403 });
            }
            try {
                const result = await caller.invoke(context, sourceId, capabilityId, input, {
                    authority: "delegated",
                    signal: context.signal,
                });
                if (result.kind === "binary") {
                    await result.stream.cancel();
                    return new Response(null, { status: 502 });
                }
                return result.kind === "success"
                    ? Response.json(result.output ?? null, { status: result.status ?? 200 })
                    : new Response(null, { status: 503 });
            } catch {
                return new Response(null, { status: 503 });
            }
        },
    };
}

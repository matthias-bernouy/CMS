import { readCaptureFile } from "../captures/files";
import type { NodeGatewayHttpNetworkFactory } from "@bernouy/cms-gateway/http/node";
import { createDescriptionCache } from "./descriptionCache";
import { contentGatewayClient } from "./gatewayClient";
import { contentPhaseObserver } from "./observe";
import { ContentDelivery, PageCapabilityAnalyzer } from "@bernouy/content/public-delivery";
import { createContentReader } from "@bernouy/content/rendering";
import { satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import { resolveInstalledCollectionAssets } from "@bernouy/repository/collections/assets";
import {
    createInstalledCollectionDocumentHandler,
    serveInstalledCollectionAsset,
    collectionMaintenanceResponse,
} from "@bernouy/repository/collections/http";
import { InMemoryCache } from "@bernouy/http-runner";
import { ProviderConnections } from "@bernouy/cms-gateway/provider/node";
import type { CmsContentDependencies, ProviderCapabilityInvocationContext } from "@bernouy/ulvia-provider";
import type { ProviderStores } from "../../stores/providerStores";
import type { createProviderGateway } from "../../gateway/createProviderGateway";
import { editorialPages } from "./editorialPages";
import { resolveSvgSources } from "./inlineSvg";
import { configureMaintenancePages } from "../maintenance/configure";

export function createPublicDelivery(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createProviderGateway>>,
    publicUrl: string,
    createNetwork?: NodeGatewayHttpNetworkFactory,
): Pick<CmsContentDependencies, "publicDelivery" | "contentQuery"> & {
    captureDelivery: (context: ProviderCapabilityInvocationContext) => ContentDelivery;
} {
    configureMaintenancePages(stores, gateway, publicUrl);
    const cache = new InMemoryCache();
    const readSelectionRevision = async () =>
        (await stores.executionState.read(gateway.siteId, [])).selections?.revision ?? 0;
    const description = createDescriptionCache(readSelectionRevision);
    const analyzer = new PageCapabilityAnalyzer({ satisfiesVersionRange, resolveCapability: async () => null });
    const content = createContentReader(stores.repo);
    const serveCollectionDocument = createInstalledCollectionDocumentHandler(stores.collections, gateway.siteId);
    const assets = { siteId: gateway.siteId, store: stores.collections };
    const connections = new ProviderConnections(stores.providerConnections, createNetwork);
    const client = (context: ProviderCapabilityInvocationContext) => {
        return contentGatewayClient({
            connections,
            context,
            siteId: gateway.siteId,
        });
    };
    const release = async (contractId: string) => {
        const route = await gateway.routes.resolve(gateway.siteId, contractId);
        if (!route) {
            throw new Error("Content target contract is unavailable");
        }
        return route.requestedRelease.admission.release;
    };
    const captureDelivery = (context: ProviderCapabilityInvocationContext) =>
        new ContentDelivery({
            content,
            observe: contentPhaseObserver(stores.logger),
            cache,
            logger: stores.logger,
            publicUrl,
            readResourceRevision: () => stores.upgradeStorage.readResourceRevision(gateway.siteId),
            readCaptureResource: (path, signal) =>
                readCaptureFile(
                    (capabilityId, input, signal) =>
                        gateway.invoker.invoke({
                            siteId: gateway.siteId,
                            contractId: "ulvia/cms.files",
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
            serveCollectionDocument,
            serveCollectionAsset: (request) => serveInstalledCollectionAsset(request, assets, ""),
            guard: async (request) =>
                (await stores.maintenancePages.resource(request)) ??
                (await collectionMaintenanceResponse(request, {
                    siteId: gateway.siteId,
                    upgrades: stores.upgradeStorage,
                    basePath: "",
                    pageResponse: (request, active) => stores.maintenancePages.page(request, active.id),
                })),
            resolveSvgSources: (sources) =>
                resolveSvgSources({ cache, assets, client: client(context), release }, sources),
            pageCapabilities: {
                requiredAccess: async (page) => {
                    const revision = await readSelectionRevision();
                    return analyzer.requiredAccess(page, (contractId) =>
                        description(contractId, revision, async () => {
                            const response = await client(context).invoke(
                                await release("ulvia/cms.installations"),
                                "capabilities.describe",
                                { contractId },
                                { authority: "provider" },
                            );
                            const value = response.output as {
                                found: boolean;
                                version: string;
                                capabilities: { id: string; access: "public" | "authenticated" | "admin" }[];
                            };
                            if (value?.found !== true && value?.found !== false) {
                                throw new Error("Capability description response is unavailable");
                            }
                            return value.found ? value : null;
                        }),
                    );
                },
            },
        });
    return {
        publicDelivery: captureDelivery,
        captureDelivery,
        contentQuery: async (context, contractId, capabilityId, input) => {
            if (!context.delegation) {
                return new Response(null, { status: 503 });
            }
            const target = await release(contractId);
            if (target.capabilities.find((item) => item.id === capabilityId)?.behavior.effect !== "query") {
                return new Response(null, { status: 403 });
            }
            try {
                const result = await client(context).invoke(target, capabilityId, input, {
                    authority: "delegated",
                    delegation: context.delegation,
                });
                if (result.stream) {
                    await result.stream.cancel();
                    return new Response(null, { status: 502 });
                }
                return Response.json(result.output ?? null, { status: result.status ?? 200 });
            } catch {
                return new Response(null, { status: 503 });
            }
        },
    };
}

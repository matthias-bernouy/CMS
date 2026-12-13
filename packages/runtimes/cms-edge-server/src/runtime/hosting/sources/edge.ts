import { PRODUCTION_EDGE_RUNTIME } from "../../edgeRuntime";
import { actorCredentialFromRequest, decodeResourceMetadata, RESOURCE_HEADER } from "@bernouy/cms-gateway/protocol";
import { resourceHttpResponse } from "@bernouy/cms-edge";
import type { Logger } from "@bernouy/logging";
import type { RuntimeEnv } from "../../../runtimeEnv";
import type { ResponseCache } from "../../resources/cache/ResponseCache";
import { publicDeliveryInvocation } from "../../resources/publicDeliveryInvocation";
import { isPublicContentAsset } from "../../resources/publicContentAssets";
import type { sourceTransport } from "./transport";

export function mountSourceEdge(
    env: RuntimeEnv,
    origin: string,
    logger: Logger,
    cache: ResponseCache,
    transport: ReturnType<typeof sourceTransport>,
) {
    const { Runner, Edge } = PRODUCTION_EDGE_RUNTIME;
    const runner = new Runner({ logger, idleTimeoutSeconds: 60 });
    const forward = async (request: Request) => {
        try {
            return await transport.forward(request);
        } finally {
            if (!["GET", "QUERY", "HEAD"].includes(request.method)) {
                cache.purge();
            }
        }
    };
    new Edge({
        runner,
        logger,
        sessionCookie: { secure: origin.startsWith("https:") },
        capabilityHandler: forward,
        queryHandler: forward,
        mutationHandler: forward,
        clientHandler: forward,
        resolveActor: async () => ({ kind: "anonymous" }),
        resourceHandler: async (request) => {
            // Credentials only exclude shared cache reuse. Access resolves the actual actor inside Core.
            const anonymous = isPublicContentAsset(request) || !actorCredentialFromRequest(request);
            return cache.handle(
                request,
                async (current) => {
                    const response = await transport.resource(
                        current,
                        publicDeliveryInvocation(current).input,
                        anonymous,
                    );
                    try {
                        const resource = decodeResourceMetadata(response.headers.get(RESOURCE_HEADER));
                        if (!response.ok || !response.body || !resource) {
                            throw new Error("Source delivery unavailable");
                        }
                        const delivered = await resourceHttpResponse(
                            {
                                kind: "binary",
                                requestId: response.headers.get("x-ulvia-request-id") ?? "",
                                resource,
                                contentType: response.headers.get("content-type") ?? "application/octet-stream",
                                stream: response.body,
                            },
                            current,
                            { kind: "anonymous" },
                            { reportOnly: env.MODE === "DEV", csp: env.CMS_CSP_ALLOWED_ORIGINS },
                        );
                        if (!anonymous) {
                            delivered.headers.set("cache-control", "private, no-store");
                        }
                        return {
                            response: delivered,
                            tags: resource.cacheTags,
                            // The browser response deliberately strips the shared s-maxage directive.
                            cacheControl: anonymous ? (resource.headers["cache-control"] ?? null) : null,
                        };
                    } catch (error) {
                        if (!response.body?.locked) {
                            await response.body?.cancel();
                        }
                        throw error;
                    }
                },
                anonymous,
            );
        },
        setupPending: async (signal) => (await transport.entry(signal)).pending === true,
    });
    return { handle: (request: Request) => runner.handle(request) };
}

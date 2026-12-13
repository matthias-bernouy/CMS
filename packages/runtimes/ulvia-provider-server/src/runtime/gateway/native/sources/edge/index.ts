import type { repositoryReadback } from "./repository";
import {
    createCapabilityHttpHandler,
    createCapabilityQueryHandler,
    createCapabilityMutationHandler,
} from "@bernouy/cms-gateway/http/handlers";
import { collectClientContracts, createCmsClientHandler } from "@bernouy/cms-gateway/client";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import { browserGateway, type NativeGateway } from "./browser";

export async function nativeEdgeRequest(
    gateway: NativeGateway,
    request: Request,
    origin: string,
    readback: ReturnType<typeof repositoryReadback>,
) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === SOURCE_RUNTIME_REPORT_PATH && request.method === "GET" && !url.search) {
        const route = await gateway.routes.resolve(gateway.scope, "ulvia/cms.installations");
        const report = route?.installation.observation?.report;
        if (!report || report.account.id !== gateway.scope.instanceId || report.status !== "ready") {
            return new Response(null, { status: 503 });
        }
        return Response.json(report, { headers: { "cache-control": "private, no-store" } });
    }
    const telemetry = request.headers.get("x-ulvia-edge-telemetry") !== null;
    if (
        telemetry &&
        (request.method !== "POST" ||
            request.headers.has("authorization") ||
            request.headers.has("cookie") ||
            ![
                "/.cms/call/ulvia/cms.monitoring/monitoring/metrics.append",
                "/.cms/call/ulvia/cms.observability/observability/logs/append",
            ].includes(path))
    ) {
        return new Response(null, { status: 403 });
    }
    // Machine requests carry a mandatory API pin and authenticate with their own return credential.
    if (
        !telemetry &&
        path.startsWith("/.cms/call/") &&
        ["x-ulvia-source-version", "x-ulvia-source-digest", "x-ulvia-delegation-ticket"].some((name) =>
            request.headers.has(name),
        )
    ) {
        return gateway.fetch(request);
    }
    const config = browserGateway(gateway, request, origin, telemetry, readback);
    if (path.startsWith("/.cms/call/")) {
        return createCapabilityHttpHandler(config)(request);
    }
    if (path.startsWith("/.cms/query/")) {
        return createCapabilityQueryHandler(config)(request);
    }
    if (path.startsWith("/.cms/mutation/")) {
        return createCapabilityMutationHandler(config)(request);
    }
    if (path === "/.cms/client/contracts" || path === "/.cms/client/capabilities") {
        return createCmsClientHandler({
            resolveActor: config.resolveActor,
            contracts: async (context, requested) => {
                const response = await config.invoker.invoke({
                    ...context,
                    contractId: "ulvia/cms.installations",
                    capabilityId: "sources.selections.get",
                    input: {},
                });
                if (response.kind !== "success") {
                    throw new Error("Source selections unavailable");
                }
                const { selections } = response.output as { selections: { sourceId: string }[] };
                const ids = selections.map((pin) => pin.sourceId);
                return collectClientContracts(requested && ids.includes(requested) ? [requested] : ids, (contractId) =>
                    config.invoker.resolveContract({ siteId: context.siteId, contractId }),
                );
            },
        })(request);
    }
    return new Response(null, { status: 404 });
}

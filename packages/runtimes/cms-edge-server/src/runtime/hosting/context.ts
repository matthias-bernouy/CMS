import type { RuntimeEnv } from "../../runtimeEnv";
import type { EdgeRoute } from "@bernouy/hosting/routing";
import type { RoutingClient } from "./client/RoutingClient";
import { sourceMetrics } from "./metrics";
import { RouteLease } from "./client/RouteLease";
import { ResponseCache } from "../resources/cache/ResponseCache";
import { mountSourceEdge } from "./sources/edge";
import { sourceTransport } from "./sources/transport";
import { createEdgeDiagnostics } from "../diagnostics";
import { assertLogAcknowledgement } from "@bernouy/observability";
export async function createTenantContext(env: RuntimeEnv, route: EdgeRoute, client: Pick<RoutingClient, "resolve">) {
    const lease = new RouteLease(route, client);
    let resourceRevision = route.resourceRevision;
    const diagnostics = createEdgeDiagnostics(
        { MODE: env.MODE },
        { instanceId: route.instanceId, origin: route.origin },
    );
    const { logger } = diagnostics;
    const cache = new ResponseCache({
        enabled: env.CMS_EDGE_RESPONSE_CACHE,
        validatedRevision: () => resourceRevision,
        maxBytes: 2 * 1024 * 1024,
        maxEntryBytes: 512 * 1024,
        maxEntries: 128,
        maxPending: 8,
        maxWaiters: 32,
        event: (outcome) => logger.debug("edge.resource.cache", { outcome }),
    });
    try {
        const transport = sourceTransport(env.CMS_HOSTING_PROVIDER_URL, lease);
        await transport.verify(route.instanceId);
        diagnostics.collector.connect(async (entries) => {
            const result = await transport.telemetry("cms.observability/observability/logs/append", { entries });
            assertLogAcknowledgement(result, entries.length);
        });
        const edge = mountSourceEdge(env, route.origin, logger, cache, transport);
        const metrics = sourceMetrics((batch) =>
            transport.telemetry("cms.monitoring/monitoring/metrics.append", batch),
        );
        return {
            handle: async (request: Request) => {
                const started = performance.now();
                let status = 500;
                try {
                    const response = await edge.handle(request);
                    status = response.status;
                    return response;
                } finally {
                    metrics?.record(status, performance.now() - started);
                }
            },
            update: (current: EdgeRoute) => {
                lease.update(current);
                if (current.resourceRevision !== resourceRevision) {
                    cache.purge();
                    resourceRevision = current.resourceRevision;
                }
            },
            close: async () => {
                await metrics?.close();
                await diagnostics.collector.close();
                cache.purge();
            },
        };
    } catch (error) {
        await diagnostics.collector.close();
        cache.purge();
        throw error;
    }
}

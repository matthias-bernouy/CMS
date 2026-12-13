import type { HostedRoute, RoutingAuthority } from "@bernouy/hosting/routing";
import type { ProviderInstanceRegistry } from "@bernouy/ulvia-provider";
import type { ProviderInstanceHost } from "../../../../instances/composition/ProviderInstanceHost";
import { normalizeRepositoryAddress } from "@bernouy/repository/features/installations";
import type { GatewayActor, GatewayResult } from "@bernouy/cms-gateway";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import type { SourceGatewayRoute } from "@bernouy/cms-gateway/source";
import { browserGateway } from "./browser";

/** A successful repository change invalidates its own instance revision. Read the committed
 * result on a fresh route, without replaying the command or extending the old lease. */
export function repositoryReadback(
    route: HostedRoute,
    routing: { authority: RoutingAuthority; instances: ProviderInstanceRegistry },
    host: ProviderInstanceHost,
    request: Request,
) {
    return async (
        actor: GatewayActor,
        target: SourceGatewayRoute,
        capability: string,
        input: unknown,
    ): Promise<Extract<GatewayResult, { kind: "success" }> | undefined> => {
        const create = capability === "initialization.repository.create";
        if (
            actor.kind !== "administrator" ||
            target.requested.sourceId !== "ulvia/cms.installations" ||
            (!create && capability !== "initialization.repository.configure") ||
            !input ||
            typeof input !== "object" ||
            !("expectedRevision" in input) ||
            input.expectedRevision !== route.instanceRevision
        ) {
            return;
        }
        const url = create
            ? route.canonicalOrigin
            : "url" in input && typeof input.url === "string"
              ? normalizeRepositoryAddress(input.url)
              : undefined;
        const fresh = await routing.authority.resolve(new URL(route.origin).hostname);
        if (
            !fresh ||
            fresh.instanceId !== route.instanceId ||
            fresh.domainRevision !== route.domainRevision ||
            fresh.origin !== route.origin ||
            fresh.canonicalOrigin !== route.canonicalOrigin ||
            fresh.instanceRevision !== route.instanceRevision + (create ? 2 : 1)
        ) {
            return;
        }
        const instance = await routing.instances.get(route.instanceId);
        if (
            !instance ||
            instance.status !== "ready" ||
            instance.revision !== fresh.instanceRevision ||
            !instance.repository.configured ||
            instance.repository.url !== url
        ) {
            return;
        }
        const lease = await host.sourceGateway(instance);
        try {
            const gateway = lease.resource;
            const current = await browserGateway(gateway, request, route.origin, false).resolveActor();
            if (
                current.kind !== "administrator" ||
                current.subjectId !== actor.subjectId ||
                current.authorizationRevision !== actor.authorizationRevision
            ) {
                return;
            }
            const result = await gateway.invoker.invoke({
                ...gateway.scope,
                actor: current,
                sourceId: target.requested.sourceId,
                expectedTarget: sourceTargetPin(target),
                capabilityId: "initialization.repository.get",
                input: {},
                signal: request.signal,
            });
            if (result.kind !== "success" || !result.output || typeof result.output !== "object") {
                return;
            }
            const state = result.output as Record<string, unknown>;
            if (
                state.revision !== instance.revision ||
                state.configured !== true ||
                state.url !== url ||
                (create && (state.repositoryEnabled !== true || state.creationStatus !== "succeeded")) ||
                !(await routing.authority.authorizeControlToken(fresh.controlLease))
            ) {
                return;
            }
            return result;
        } finally {
            lease.release();
        }
    };
}

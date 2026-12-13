import type { repositoryReadback } from "./repository";
import { GatewayError } from "@bernouy/cms-gateway";
import type { GatewayActor } from "@bernouy/cms-gateway";
import type { GatewayHttpInvoker } from "@bernouy/cms-gateway/http";
import {
    actorCredentialFromRequest,
    decodeRequestContext,
    REQUEST_CONTEXT_HEADER,
} from "@bernouy/cms-gateway/protocol";
import { SourceGatewayError, sourceTargetPin } from "@bernouy/cms-gateway/source";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { createNativeSourceGateway } from "..";

export type NativeGateway = Awaited<ReturnType<typeof createNativeSourceGateway>>;

/** One authenticated Edge request owns its API views. The Source Gateway rechecks every target before dispatch. */
export function browserGateway(
    gateway: NativeGateway,
    request: Request,
    origin: string,
    telemetry: boolean,
    readback?: ReturnType<typeof repositoryReadback>,
) {
    const { scope, routes } = gateway;
    const load = async (sourceId: string) => {
        const route = await routes.resolve(scope, sourceId);
        if (!route) {
            throw new GatewayError("not_selected", "Source unavailable");
        }
        const source =
            route.source.digest === route.requested.digest
                ? route.source
                : await gateway.sources.get(sourceId, route.requested.version);
        if (!source || source.digest !== route.requested.digest) {
            throw new GatewayError("stale_route", "Source changed");
        }
        return { route, api: (await sourceExecutionProjection(source)).api };
    };
    const pending = new Map<string, ReturnType<typeof load>>();
    const read = (id: string) => {
        const current = pending.get(id);
        if (current) {
            return current;
        }
        if (pending.size >= 256) {
            throw new GatewayError("invalid_route", "Too many Source references");
        }
        const next = load(id);
        pending.set(id, next);
        return next;
    };
    const invoker: GatewayHttpInvoker = {
        resolveContract: async ({ contractId, siteId }) => {
            if (siteId !== scope.siteId) {
                throw new GatewayError("not_authorized", "Foreign site");
            }
            return (await read(contractId)).api;
        },
        invoke: async ({ actor, contractId, siteId, expectedTarget, delegationTicket, ...value }) => {
            if (
                siteId !== scope.siteId ||
                expectedTarget ||
                delegationTicket ||
                actor.kind === "provider" ||
                actor.kind === "system"
            ) {
                throw new GatewayError("not_authorized", "Invalid browser authority");
            }
            const { route } = await read(contractId);
            const resourceContext =
                contractId === "ulvia/cms.content" && value.capabilityId === "delivery.resolve-resource"
                    ? decodeRequestContext(request.headers.get(REQUEST_CONTEXT_HEADER))
                    : undefined;
            if (resourceContext?.resource?.url && new URL(resourceContext.resource.url).origin !== origin) {
                throw new GatewayError("invalid_input", "Foreign resource origin");
            }
            try {
                return await gateway.invoker.invoke({
                    ...value,
                    ...scope,
                    sourceId: contractId,
                    actor: telemetry ? { kind: "system", serviceId: "cms-edge" } : actor,
                    expectedTarget: sourceTargetPin(route),
                    ...(resourceContext ? { requestContext: resourceContext } : {}),
                });
            } catch (error) {
                if (error instanceof SourceGatewayError) {
                    if (error.code === "outcome_unknown" && readback && !telemetry) {
                        const observed = await readback(actor, route, value.capabilityId, value.input).catch(
                            () => undefined,
                        );
                        if (observed) {
                            return { ...observed, requestId: error.requestId ?? observed.requestId };
                        }
                    }
                    const code =
                        error.code === "invalid_source_response"
                            ? "invalid_provider_response"
                            : error.code === "limit_exceeded"
                              ? "rate_limited"
                              : error.code;
                    throw new GatewayError(code, error.message, error.requestId);
                }
                throw error;
            }
        },
    };
    const resolveActor = async (): Promise<GatewayActor> => {
        const actorCredential = actorCredentialFromRequest(request);
        if (!actorCredential || telemetry) {
            return { kind: "anonymous" };
        }
        const response = await invoker.invoke({
            siteId: scope.siteId,
            contractId: "ulvia/cms.access",
            capabilityId: "resolve-actor",
            actor: { kind: "anonymous" },
            actorCredential,
            input: {},
            signal: request.signal,
        });
        if (response.kind !== "success") {
            throw new GatewayError("not_authorized", "Actor unavailable");
        }
        const actor = response.output as Record<string, unknown>;
        if (actor.state === "anonymous") {
            return { kind: "anonymous" };
        }
        if (
            actor.state !== "authenticated" ||
            typeof actor.subjectId !== "string" ||
            typeof actor.administrator !== "boolean" ||
            !Number.isSafeInteger(actor.authorizationRevision)
        ) {
            throw new GatewayError("not_authorized", "Invalid actor");
        }
        return {
            kind: actor.administrator ? "administrator" : "user",
            subjectId: actor.subjectId,
            authorizationRevision: Number(actor.authorizationRevision),
        };
    };
    return {
        invoker,
        resolveActor,
        siteId: scope.siteId,
        basePath: "/",
        resolveCapability: async (id: string, capabilityId: string) => {
            const { route } = await read(id);
            const capability = route.capabilities.find(({ definition }) => definition.id === capabilityId)?.definition;
            return capability
                ? {
                      access: capability.access,
                      effect: capability.behavior.effect,
                      outputType: capability.output.type,
                      ...(capability.behavior.effect === "command"
                          ? { idempotency: capability.behavior.idempotency }
                          : {}),
                  }
                : null;
        },
    };
}

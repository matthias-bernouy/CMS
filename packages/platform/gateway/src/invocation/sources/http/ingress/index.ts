import type { SourceHttpHandlerOptions } from "./interfaces";
import type { GatewayResult } from "cms-gateway/invocation/interfaces/Invocation";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { SourceGatewayError } from "../../errors";
import { captureSourceInvocation } from "../../core/capture/invocation";
import { sourceTarget } from "../../core/authorization";
import { requestIdempotencyKey } from "cms-gateway/invocation/http/route/input";
import { gatewayResultResponse } from "cms-gateway/invocation/http/response/serialize";
import { readGatewayRequestContext } from "cms-gateway/invocation/http/readRequestContext";
import { sourceHttpTarget, sourceHttpBinding, sourceHttpExpectedPin } from "./routes";
import { sourceHttpFailure } from "./failure";
import { CMS_CAPABILITY_CALL_ROUTE } from "cms-gateway/invocation/http/routes";
import { sourceDelegationHash } from "cms-gateway/access/sources/core/records";
import { captureHttpAuthentication } from "./authentication";
import { readSourceHttpInput } from "./input";

/** Native ingress has no predecessor catalogue, claims or actor fallback. The host owns authentication. */
export function createSourceHttpHandler(value: SourceHttpHandlerOptions): (request: Request) => Promise<Response> {
    const scope = Object.freeze({ ...value.scope });
    assertSourceScope(scope, scope);
    const authenticate = value.authenticate.bind(value);
    const resolve = value.routes.resolve.bind(value.routes);
    const invoke = value.invoker.invoke.bind(value.invoker);
    const assertAuthorized = value.invoker.assertAuthorized.bind(value.invoker);
    const prefix = value.prefix ?? CMS_CAPABILITY_CALL_ROUTE;
    const requestHeaders = Object.freeze([...(value.requestHeaders ?? [])]);
    const jsonBodyTimeoutMs = value.jsonBodyTimeoutMs ?? 15_000;
    if (!Number.isSafeInteger(jsonBodyTimeoutMs) || jsonBodyTimeoutMs < 1 || jsonBodyTimeoutMs > 120_000) {
        throw new TypeError("Invalid native Source HTTP JSON body deadline");
    }
    if (
        !/^\/[A-Za-z0-9._/-]{1,1024}$/u.test(prefix) ||
        prefix.endsWith("/") ||
        prefix.includes("//") ||
        prefix.includes("..")
    ) {
        throw new TypeError("Invalid native Source HTTP prefix");
    }
    return async (request) => {
        let result: GatewayResult | undefined;
        try {
            request.signal.throwIfAborted();
            const authentication = await authenticate(request);
            request.signal.throwIfAborted();
            if (!authentication) {
                void request.body?.cancel().catch(() => undefined);
                return new Response(null, { status: 401, headers: { "cache-control": "private, no-store" } });
            }
            const authenticated = captureHttpAuthentication(authentication);
            const target = sourceHttpTarget(request, prefix);
            const route = await resolve(scope, target.sourceId);
            request.signal.throwIfAborted();
            if (!route) {
                throw new SourceGatewayError("not_selected", "No Source is selected");
            }
            assertSourceScope(route, scope);
            if (route.requested.sourceId !== target.sourceId) {
                throw new SourceGatewayError("invalid_route", "Source route identity disagrees");
            }
            const selected = sourceHttpBinding(route, request.method, target.path);
            const ticket = request.headers.get("x-ulvia-delegation-ticket");
            if (ticket !== null) {
                if (authenticated.actor.kind !== "source") {
                    throw new SourceGatewayError("not_authorized", "Only authenticated Sources may delegate");
                }
                try {
                    sourceDelegationHash(ticket);
                } catch {
                    throw new SourceGatewayError("invalid_input", "Invalid Source delegation ticket");
                }
            }
            sourceHttpExpectedPin(request, route, authenticated.actor.kind === "source");
            const prepared = captureSourceInvocation({
                ...scope,
                sourceId: target.sourceId,
                capabilityId: selected.capability.id,
                actor: authenticated.actor,
                input: {},
                bindingId: selected.bindingId,
                bindingTransport: "http",
                expectedTarget: sourceTarget(route),
                idempotencyKey: requestIdempotencyKey(request, selected),
                ...(request.method === "HEAD" ? { metadataOnly: true } : {}),
                ...(ticket ? { delegationTicket: ticket } : {}),
                ...(authenticated.actorCredential ? { actorCredential: authenticated.actorCredential } : {}),
                ...(authenticated.trace ? { trace: authenticated.trace } : {}),
                ...(authenticated.eventCausation ? { eventCausation: authenticated.eventCausation } : {}),
                requestContext: readGatewayRequestContext(
                    request,
                    false,
                    requestHeaders,
                    authenticated.actor.kind === "source",
                ),
            });
            const { input: _, ...authorization } = prepared;
            await assertAuthorized(authorization);
            const input = await readSourceHttpInput(request, selected, jsonBodyTimeoutMs);
            result = await invoke({ ...prepared, ...input, signal: request.signal });
            return gatewayResultResponse(
                result.kind === "not-modified"
                    ? result
                    : {
                          ...result,
                          status:
                              result.status ??
                              (result.kind === "declared-error"
                                  ? selected.binding.response.errorStatuses[result.errorCode]
                                  : selected.binding.response.successStatuses[0]),
                      },
                request.method,
                result.kind === "binary" &&
                    authenticated.actor.kind === "anonymous" &&
                    !request.headers.has("authorization") &&
                    !authenticated.actorCredential &&
                    selected.capability.access === "public" &&
                    selected.capability.behavior.effect === "query" &&
                    !selected.capability.behavior.sensitive,
            );
        } catch (error) {
            if (request.body && !request.body.locked) {
                void request.body.cancel(error).catch(() => undefined);
            }
            if (result?.kind === "binary" && !result.stream.locked) {
                void result.stream.cancel(error).catch(() => undefined);
            }
            return sourceHttpFailure(request, error);
        }
    };
}

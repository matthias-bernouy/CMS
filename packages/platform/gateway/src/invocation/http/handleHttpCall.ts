import { readBindingInput, requestIdempotencyKey } from "./route/input";
import { gatewayResultResponse, gatewayFailureResponse } from "./response/serialize";
import { isResourceId } from "@bernouy/resource-identity";
import type { GatewayHttpInvoker } from "./route/interfaces";
import { resolveGatewayHttpRoute } from "./route/bindings";
import { GatewayError } from "cms-gateway/invocation/core/GatewayError";
import type { GatewayActor, GatewayInvocation } from "cms-gateway/invocation/interfaces/Invocation";

export interface GatewayHttpCallOptions {
    readonly trace?: GatewayInvocation["trace"];
    readonly invoker: GatewayHttpInvoker;
    readonly siteId: string;
    readonly actor: GatewayActor;
    readonly prefix: string;
    readonly requestHeaders?: readonly string[];
    /** Set by the host only for its authenticated Provider entrypoint. */
    readonly trustedRequestContext?: boolean;
    readonly onFailure?: GatewayHttpFailureObserver;
    readonly delegationTicket?: string;
    readonly actorCredential?: GatewayInvocation["actorCredential"];
}

export type GatewayHttpFailure = Readonly<{
    code: string;
    status: number;
    phase: "authorization" | "invocation";
}>;

export type GatewayHttpFailureObserver = (failure: GatewayHttpFailure, error: unknown) => void;

/** Resolves the admitted HTTP binding and invokes it through the normal authorization path. */
export async function handleGatewayHttpCall(request: Request, options: GatewayHttpCallOptions): Promise<Response> {
    try {
        const target = parseTarget(request, options.prefix);
        const route = await resolveGatewayHttpRoute(options.invoker, {
            siteId: options.siteId,
            contractId: target.contractId,
            method: request.method,
            path: target.bindingPath,
        });
        const { input, binaryBody } = await readBindingInput(request, route);
        const idempotencyKey = requestIdempotencyKey(request, route);
        const result = await options.invoker.invoke({
            siteId: options.siteId,
            requestContext: readGatewayRequestContext(
                request,
                false,
                options.requestHeaders,
                options.actor.kind === "provider" || options.trustedRequestContext,
            ),
            signal: request.signal,
            ...(options.trace ? { trace: options.trace } : {}),
            contractId: target.contractId,
            capabilityId: route.capability.id,
            actor: options.actor,
            ...(options.delegationTicket ? { delegationTicket: options.delegationTicket } : {}),
            ...(request.method === "HEAD" ? { metadataOnly: true } : {}),
            ...(route.bindingId ? { bindingId: route.bindingId, bindingTransport: "http" } : {}),
            ...(idempotencyKey ? { idempotencyKey } : {}),
            ...(binaryBody ? { binaryBody } : {}),
            ...(options.actorCredential ? { actorCredential: options.actorCredential } : {}),
            input,
        });
        return gatewayResultResponse(
            result.kind === "not-modified"
                ? result
                : {
                      ...result,
                      status:
                          result.status ??
                          (result.kind === "declared-error"
                              ? route.binding.response.errorStatuses[result.errorCode]
                              : route.binding.response.successStatuses[0]),
                  },
            request.method,
            options.actor.kind === "anonymous" &&
                !options.trustedRequestContext &&
                !request.headers.has("authorization") &&
                route.capability.access === "public" &&
                route.capability.behavior.effect === "query",
        );
    } catch (error) {
        const head = request.method === "HEAD";
        const code = error instanceof GatewayError ? error.code : "internal_error";
        const status = error instanceof GatewayError ? errorStatus(error, options.actor) : 500;
        observeFailure(options.onFailure, { code, status, phase: "invocation" }, error);
        if (head && code !== "invalid_input") {
            return headFailure(code, status, error instanceof GatewayError ? error.requestId : undefined);
        }
        return gatewayFailureResponse(code, status, error instanceof GatewayError ? error.requestId : undefined, {
            request,
            cause: error,
            trustedContext: options.actor.kind === "provider" || options.trustedRequestContext,
        });
    }
}

export function observeFailure(
    observer: GatewayHttpFailureObserver | undefined,
    failure: GatewayHttpFailure,
    error: unknown,
): void {
    try {
        observer?.(failure, error);
    } catch {
        // Observability must never alter the capability response.
    }
}

function headFailure(code: string, status: number, requestId?: string): Response {
    return new Response(null, {
        status,
        headers: {
            "cache-control": "private, no-store",
            "x-ulvia-error-code": encodeURIComponent(code),
            ...(requestId ? { "x-ulvia-request-id": requestId } : {}),
        },
    });
}

function parseTarget(request: Request, prefix: string): { contractId: string; bindingPath: string } {
    const pathname = new URL(request.url).pathname;
    if (!pathname.startsWith(`${prefix}/`)) {
        throw new GatewayError("invalid_route", "request is outside the gateway route");
    }
    const suffix = pathname.slice(prefix.length + 1);
    const separator = suffix.indexOf("/", suffix.indexOf("/") + 1);
    const encodedContractId = separator < 0 ? suffix : suffix.slice(0, separator);
    const bindingPath = separator < 0 ? "/" : suffix.slice(separator);
    let contractId: string;
    try {
        contractId = encodedContractId.split("/").map(decodeURIComponent).join("/");
    } catch {
        throw new GatewayError("invalid_input", "contract identifier is malformed");
    }
    if (!isResourceId(contractId) || !bindingPath.startsWith("/")) {
        throw new GatewayError("invalid_input", "contract route is invalid");
    }
    return { contractId, bindingPath };
}

function errorStatus(error: GatewayError, actor: GatewayActor): number {
    switch (error.code) {
        case "invalid_input":
            return 400;
        case "outcome_unknown":
            return 409;
        case "not_selected":
        case "invalid_route":
            return 404;
        case "rate_limited":
            return 429;
        case "not_authorized":
            return actor.kind === "anonymous" ? 401 : 403;
        case "unsupported_behavior":
            return 501;
        case "invalid_provider_response":
        case "transport_failure":
            return 502;
        default:
            return 503;
    }
}

import { readGatewayRequestContext } from "./readRequestContext";

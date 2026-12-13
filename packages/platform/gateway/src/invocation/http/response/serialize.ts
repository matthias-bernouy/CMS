import { inputFailureResponse } from "cms-gateway/protocol/http/inputFailure";
import { RESOURCE_HEADER } from "../../resource/metadata";
import { encodeSessionEffect, SESSION_EFFECT_HEADER } from "cms-gateway/protocol/TrustedCapabilityEffects";
import type { GatewayResult } from "cms-gateway/invocation/interfaces/Invocation";

export function gatewayResultResponse(result: GatewayResult, method: string, allowPublicCache = false): Response {
    const responseHeaders = {
        ...result.responseHeaders,
        ...(!allowPublicCache ? { "cache-control": "private, no-store" } : {}),
    };
    const effectHeader: Record<string, string> = result.responseEffect
        ? { [SESSION_EFFECT_HEADER]: encodeSessionEffect(result.responseEffect) }
        : {};
    if (result.kind === "not-modified") {
        return new Response(null, {
            status: 304,
            headers: { ...responseHeaders, "x-ulvia-request-id": result.requestId },
        });
    }
    if (result.kind === "binary") {
        if (method === "HEAD") {
            void result.stream.cancel().catch(() => undefined);
        }
        return new Response(method === "HEAD" ? null : result.stream, {
            status: result.status ?? 200,
            headers: {
                "content-type": result.contentType,
                ...(result.resource ? { [RESOURCE_HEADER]: JSON.stringify(result.resource) } : {}),
                "x-content-type-options": "nosniff",
                "x-ulvia-request-id": result.requestId,
                ...(result.contentLength === undefined ? {} : { "content-length": String(result.contentLength) }),
                ...responseHeaders,
                ...effectHeader,
            },
        });
    }
    if (method === "HEAD" && result.kind === "declared-error") {
        return new Response(null, {
            status: result.status ?? 409,
            headers: {
                "cache-control": "private, no-store",
                "x-ulvia-error-code": encodeURIComponent(result.errorCode),
                "x-ulvia-request-id": result.requestId,
                ...responseHeaders,
                ...effectHeader,
            },
        });
    }
    if (result.status === 204 || result.status === 205) {
        return new Response(null, {
            status: result.status ?? 200,
            headers: {
                "cache-control": "private, no-store",
                "x-ulvia-request-id": result.requestId,
                ...responseHeaders,
                ...effectHeader,
            },
        });
    }
    return result.kind === "success"
        ? jsonResponse(result.output ?? null, result.status ?? 200, result.requestId, {
              ...responseHeaders,
              ...effectHeader,
          })
        : jsonResponse(
              {
                  error: {
                      code: result.errorCode,
                      retryable: result.retryable,
                      ...(result.output === undefined ? {} : { output: result.output }),
                  },
              },
              result.status ?? 409,
              result.requestId,
              { ...responseHeaders, ...effectHeader },
          );
}

export function gatewayFailureResponse(
    code: string,
    status: number,
    requestId?: string,
    input?: Readonly<{ request: Request; cause?: unknown; trustedContext?: boolean }>,
): Response {
    if (code === "invalid_input" && input) {
        return inputFailureResponse(input.request, status, input.cause, requestId, input.trustedContext);
    }
    return jsonResponse({ failure: { code, retryable: retryableGatewayFailure(code) } }, status, requestId);
}

function retryableGatewayFailure(code: string): boolean {
    return [
        "installation_unavailable",
        "internal_error",
        "media_busy",
        "media_unavailable",
        "not_ready",
        "rate_limited",
        "stale_route",
        "transport_failure",
    ].includes(code);
}

function jsonResponse(
    value: unknown,
    status: number,
    requestId?: string,
    responseHeaders?: Readonly<Record<string, string>>,
): Response {
    return Response.json(value, {
        status,
        headers: {
            "cache-control": "private, no-store",
            ...(requestId ? { "x-ulvia-request-id": requestId } : {}),
            ...responseHeaders,
        },
    });
}

import { SourceGatewayError } from "../../errors";
import { GatewayError } from "cms-gateway/invocation/core/GatewayError";
import { gatewayFailureResponse } from "cms-gateway/invocation/http/response/serialize";
import { SourceHttpBodyTimeout } from "./input";

/** Preserve explicit public failure envelopes while keeping implementation errors private. */
export function sourceHttpFailure(request: Request, error: unknown): Response {
    const known = error instanceof SourceGatewayError || error instanceof GatewayError;
    const code = known ? error.code : error instanceof SourceHttpBodyTimeout ? "request_timeout" : "internal_error";
    const status =
        code === "request_timeout"
            ? 408
            : code === "invalid_input"
              ? 400
              : code === "not_authorized"
                ? 403
                : code === "rate_limited"
                  ? 429
                  : code === "not_selected" || code === "invalid_route"
                    ? 404
                    : code === "outcome_unknown" || code === "stale_route"
                      ? 409
                      : code === "unsupported_behavior"
                        ? 501
                        : code === "invalid_source_response" || code === "transport_failure"
                          ? 502
                          : 503;
    const requestId = known ? error.requestId : undefined;
    if (request.method === "HEAD") {
        return new Response(null, {
            status,
            headers: {
                "cache-control": "private, no-store",
                "x-ulvia-error-code": encodeURIComponent(code),
                ...(requestId ? { "x-ulvia-request-id": requestId } : {}),
            },
        });
    }
    return gatewayFailureResponse(code, status, requestId, { request, cause: error });
}

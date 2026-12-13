import type { PreparedSourceClientCall } from "./prepare";
import type { PreparedHttpInvocation } from "cms-gateway/invocation/http/transport/buildHttpInvocation";
import type { HttpResponseLifecycle } from "cms-gateway/invocation/http/transport/readHttpResponse";
import type { GatewayResult } from "cms-gateway/invocation/interfaces/Invocation";
import { readCapabilityHttpResponse } from "cms-gateway/invocation/http/transport/readHttpResponse";
import { readBounded } from "cms-gateway/invocation/http/transport/readBounded";
import { decodeHttpResponse } from "cms-gateway/invocation/http/response/validate";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { validateSchemaEnvelope } from "@bernouy/ulvia-sources/language/resolution";
import { fields, requestId as parseRequestId } from "cms-gateway/protocol/source/fields";
import { SourceGatewayClientError } from "./interfaces";

/** Read an error body once, without teeing a stream into an unbounded clone queue. */
export async function readSourceClientResponse(
    call: PreparedSourceClientCall,
    wire: PreparedHttpInvocation,
    response: Response,
    lifecycle: HttpResponseLifecycle,
): Promise<GatewayResult> {
    const rawId = response.headers.get("x-ulvia-request-id");
    const requestId = rawId === null ? undefined : parseRequestId(rawId);
    if (
        response.redirected ||
        (response.status >= 300 && response.status < 400 && response.status !== 304) ||
        (response.headers.has("content-encoding") && response.headers.get("content-encoding") !== "identity")
    ) {
        throw new TypeError("Invalid native Gateway response transport");
    }
    if (response.status >= 400) {
        const bytes = await readBounded(response, lifecycle.maxResponseBytes, lifecycle.signal);
        if ((response.status === 401 || response.status === 429) && bytes.byteLength === 0) {
            throw new SourceGatewayClientError(
                "gateway",
                response.status === 429 ? "rate_limited" : "not_authorized",
                response.status === 429,
                response.status,
                undefined,
                requestId,
            );
        }
        if (call.binding.method === "HEAD") {
            if (bytes.byteLength !== 0) {
                throw new TypeError("Native Gateway HEAD error has a body");
            }
            const code = response.headers.get("x-ulvia-error-code");
            if (code && /^[a-z_]{1,64}$/u.test(code)) {
                throw new SourceGatewayClientError("gateway", code, false, response.status, undefined, requestId);
            }
        } else if (bytes.byteLength <= 8192) {
            const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
            if (contentType === "application/json") {
                const envelope = parseStrictJson(bytes, 8192, 64);
                if (envelope && typeof envelope === "object" && Object.hasOwn(envelope, "failure")) {
                    fields(envelope, ["failure"]);
                    const failure = fields(
                        (envelope as Record<string, unknown>).failure,
                        ["code", "retryable"],
                        ["output"],
                    );
                    if (
                        typeof failure.code !== "string" ||
                        !/^[a-z_]{1,64}$/u.test(failure.code) ||
                        typeof failure.retryable !== "boolean" ||
                        (failure.code === "outcome_unknown" && failure.retryable)
                    ) {
                        throw new TypeError("Invalid native Gateway failure");
                    }
                    if (failure.output !== undefined) {
                        const output = fields(failure.output, ["message"]);
                        if (
                            typeof output.message !== "string" ||
                            output.message.length < 1 ||
                            output.message.length > 2048
                        ) {
                            throw new TypeError("Invalid native Gateway failure output");
                        }
                    }
                    throw new SourceGatewayClientError(
                        "gateway",
                        failure.code,
                        failure.retryable,
                        response.status,
                        failure.output,
                        requestId,
                    );
                }
            }
        }
        response = new Response(call.binding.method === "HEAD" ? null : new Uint8Array(bytes), {
            status: response.status,
            headers: response.headers,
        });
    }
    if (!requestId) {
        throw new TypeError("Native Gateway outcome has no server request identity");
    }
    const decoded = await readCapabilityHttpResponse(
        { ...call, endpoint: wire.origin, requestId },
        wire,
        response,
        lifecycle,
    );
    try {
        const result = decodeHttpResponse(call.capability, call.binding, decoded, requestId, (schema, value) => {
            // Dynamic fields were materialized and authorized by the Gateway; the client checks their envelope.
            validateSchemaEnvelope(schema, value);
            return value;
        });
        if (result.kind === "declared-error") {
            throw new SourceGatewayClientError(
                "declared",
                result.errorCode,
                result.retryable,
                result.status,
                result.output,
                requestId,
            );
        }
        return result;
    } catch (error) {
        void decoded.stream?.cancel(error).catch(() => undefined);
        throw error;
    }
}

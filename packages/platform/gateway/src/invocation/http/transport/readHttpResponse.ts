import { RESOURCE_HEADER, decodeResourceMetadata } from "../../resource/metadata";
import { decodeHttpParameter } from "@bernouy/ulvia-sources/language/bindings";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { GatewayError } from "cms-gateway/invocation/core/GatewayError";
import { selectResponseHeaders } from "cms-gateway/protocol/http/headers";
import { isRevalidationRequest } from "cms-gateway/protocol/http/conditional";
import { decodeSessionEffect } from "cms-gateway/protocol/TrustedCapabilityEffects";
import type { GatewayHttpTransportResponse } from "../route/interfaces";
import type { GatewayRequestContext } from "cms-gateway/protocol/http/requestContext";
import type { BoundHttpInvocation, PreparedHttpInvocation } from "./buildHttpInvocation";
import { parseContentLength, boundedStream, emptyPrefetch, prefetchBody } from "./binaryResponse";
import { readBounded } from "./readBounded";

interface HttpResponseRequest extends BoundHttpInvocation {
    readonly requestId: string;
    readonly requestContext?: GatewayRequestContext;
}
export interface HttpResponseLifecycle {
    readonly abort: AbortController;
    readonly signal: AbortSignal;
    readonly firstByteTimeout: ReturnType<typeof setTimeout>;
    readonly maxResponseBytes: number;
    readonly maxBinaryResponseBytes: number;
    readonly inactivityTimeoutMs: number;
}

/** Shared bounded HTTP decoding; identity and publication models stay in the caller. */
export async function readCapabilityHttpResponse(
    request: HttpResponseRequest,
    prepared: PreparedHttpInvocation,
    response: Response,
    limits: HttpResponseLifecycle,
): Promise<GatewayHttpTransportResponse> {
    const { abort, signal, firstByteTimeout } = limits;
    try {
        if (
            response.status === 304 &&
            request.capability.behavior.effect === "query" &&
            request.capability.behavior.execution === "sync" &&
            (request.capability.output.type !== "binary" || !request.capability.output.resource) &&
            isRevalidationRequest(
                request.binding.method,
                new Headers({ ...prepared.headers, ...request.requestContext?.headers }),
            )
        ) {
            await readBounded(response, 0, signal);
            clearTimeout(firstByteTimeout);
            return { status: 304, notModified: true, responseHeaders: allowedResponseHeaders(response.headers) };
        }
        if (response.redirected || (response.status >= 300 && response.status < 400)) {
            throw new TypeError("provider redirects are forbidden");
        }
        if (response.headers.has("content-encoding") && response.headers.get("content-encoding") !== "identity") {
            throw new TypeError("Provider ignored identity transfer encoding negotiation");
        }
        const contentType = response.headers.get("content-type") ?? undefined;
        const responseHeaders = allowedResponseHeaders(response.headers);
        const responseEffect = decodeSessionEffect(response.headers.get("x-ulvia-session-effect"));
        const maximum =
            request.binding.response.kind !== "operation-handle" &&
            request.capability.output.type === "binary" &&
            request.binding.response.successStatuses.includes(response.status)
                ? Math.min(limits.maxBinaryResponseBytes, request.capability.output.maxBytes)
                : limits.maxResponseBytes;
        const isBinarySuccess =
            request.binding.response.kind !== "operation-handle" &&
            request.capability.output.type === "binary" &&
            request.binding.response.successStatuses.includes(response.status);
        if (isBinarySuccess) {
            const resource =
                request.capability.output.type === "binary" && request.capability.output.resource
                    ? decodeResourceMetadata(response.headers.get(RESOURCE_HEADER))
                    : undefined;
            if (request.capability.output.type === "binary" && request.capability.output.resource && !resource) {
                throw new TypeError("Missing resource metadata");
            }
            const contentLength = parseContentLength(response.headers.get("content-length"), maximum);
            const prefetched =
                request.binding.method === "HEAD"
                    ? emptyPrefetch(response.body)
                    : await prefetchBody(response.body, signal, contentLength);
            clearTimeout(firstByteTimeout);
            return {
                status: response.status,
                ...(resource ? { resource } : {}),
                contentType,
                stream: boundedStream(prefetched, maximum, abort, limits.inactivityTimeoutMs, signal),
                ...(contentLength === undefined ? {} : { contentLength }),
                responseHeaders,
                ...(responseEffect ? { responseEffect } : {}),
            };
        }
        const bytes = await readBounded(response, maximum, signal);
        clearTimeout(firstByteTimeout);
        if (request.binding.response.successStatuses.includes(response.status)) {
            return {
                status: response.status,
                contentType,
                responseHeaders,
                output: bytes.byteLength ? parseStrictJson(bytes, limits.maxResponseBytes, 64) : null,
                ...(responseEffect ? { responseEffect } : {}),
            };
        }
        if (request.binding.response.errorEnvelope.kind === "headers") {
            return {
                ...headError(response, request, bytes),
                responseHeaders,
                ...(responseEffect ? { responseEffect } : {}),
            };
        }
        if (contentType?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
            throw new TypeError("provider error content type is invalid");
        }
        const envelope = bytes.byteLength ? parseStrictJson(bytes, limits.maxResponseBytes, 64) : null;
        if (!envelope || typeof envelope !== "object" || Array.isArray(envelope) || !("error" in envelope)) {
            throw new TypeError("provider error envelope is invalid");
        }
        const error = envelope.error;
        if (!error || typeof error !== "object" || Array.isArray(error)) {
            throw new TypeError("provider error envelope is invalid");
        }
        const fields = error as Record<string, unknown>;
        if (typeof fields.code !== "string") {
            throw new TypeError("provider error code is invalid");
        }
        return {
            status: response.status,
            contentType,
            responseHeaders,
            errorCode: fields.code,
            ...(responseEffect ? { responseEffect } : {}),
            ...(Object.hasOwn(fields, "output") ? { output: fields.output } : {}),
        };
    } catch {
        void response.body?.cancel().catch(() => undefined);
        clearTimeout(firstByteTimeout);
        if (signal.aborted) {
            throw signal.reason;
        }
        throw new GatewayError("invalid_provider_response", "provider returned an invalid HTTP response");
    }
}

const allowedResponseHeaders = selectResponseHeaders;

function headError(
    response: Response,
    request: Pick<HttpResponseRequest, "requestId">,
    bytes: Uint8Array,
): GatewayHttpTransportResponse {
    if (bytes.byteLength) {
        throw new TypeError("HEAD error cannot contain a body");
    }
    const stringSchema = { type: "string" as const, maxLength: 128 };
    const code = decodeHttpParameter(stringSchema, response.headers.get("x-ulvia-error-code") ?? undefined);
    const requestId = decodeHttpParameter(stringSchema, response.headers.get("x-ulvia-request-id") ?? undefined);
    if (typeof code !== "string" || requestId !== request.requestId) {
        throw new TypeError("HEAD error headers are invalid");
    }
    return { status: response.status, errorCode: code };
}

import { buildPreparedHttpInvocation } from "cms-gateway/invocation/http/transport/buildHttpInvocation";
import { readCapabilityHttpResponse } from "cms-gateway/invocation/http/transport/readHttpResponse";
import { decodeHttpResponse, validateHttpResponse } from "cms-gateway/invocation/http/response/validate";
import { withAbort } from "cms-gateway/invocation/http/transport/withAbort";
import { MAX_GATEWAY_JSON_BYTES } from "cms-gateway/invocation/core/snapshotInvocation";
import type { SourceTransportRequest, SourceHttpTransportOptions, SourceHttpExchange } from "./interfaces";
import { SourceGatewayError } from "../errors";
import { prepareSourceHttpRequest } from "./prepare";

/** Native Source HTTP transport. The injected host network must fence and issue authority after DNS. */
export class SourceHttpTransport {
    private readonly options: Required<Omit<SourceHttpTransportOptions, "network" | "nowSeconds">> &
        Pick<SourceHttpTransportOptions, "network" | "nowSeconds">;
    constructor(value: SourceHttpTransportOptions) {
        if (
            !value ||
            typeof value.network?.exchange !== "function" ||
            (value.nowSeconds !== undefined && typeof value.nowSeconds !== "function")
        ) {
            throw new TypeError("Source transport requires a host network and valid clock");
        }
        this.options = Object.freeze({
            ...value,
            network: Object.freeze({ exchange: value.network.exchange.bind(value.network) }),
            maxResponseBytes: bound(value.maxResponseBytes ?? MAX_GATEWAY_JSON_BYTES),
            maxBinaryResponseBytes: bound(value.maxBinaryResponseBytes ?? 10 * 1024 * 1024 * 1024),
            firstByteTimeoutMs: bound(value.firstByteTimeoutMs ?? 15_000),
            inactivityTimeoutMs: bound(value.inactivityTimeoutMs ?? 15_000),
        });
    }
    send(value: SourceTransportRequest) {
        return this.exchange(value, validateHttpResponse);
    }
    sendForGateway(value: SourceTransportRequest) {
        return this.exchange(value, decodeHttpResponse);
    }
    private async exchange(value: SourceTransportRequest, decode: typeof validateHttpResponse) {
        const request = prepareSourceHttpRequest(
            value,
            (this.options.nowSeconds ?? (() => Math.floor(Date.now() / 1000)))(),
        );
        const prepared = buildPreparedHttpInvocation(request);
        const abort = new AbortController();
        const signal = request.signal ? AbortSignal.any([request.signal, abort.signal]) : abort.signal;
        const firstByteTimeout = setTimeout(
            () => abort.abort(new DOMException("Source first byte timed out", "TimeoutError")),
            this.options.firstByteTimeoutMs,
        );
        const exchange: SourceHttpExchange = Object.freeze({
            ...prepared,
            claims: request.claims,
            credentialRef: request.credentialRef,
            bodyLimit: request.bodyLimit,
            boundHeaderNames: Object.freeze(request.binding.headers.map(({ wireName }) => wireName)),
            signal,
            ...(request.requestContext ? { requestContext: request.requestContext } : {}),
            ...(request.onDispatch ? { onDispatch: request.onDispatch } : {}),
            ...(request.authorizeDispatch ? { authorizeDispatch: request.authorizeDispatch } : {}),
            ...(request.idempotencyKey ? { idempotencyKey: request.idempotencyKey } : {}),
            ...(request.actorCredential ? { actorCredential: request.actorCredential } : {}),
            accept:
                request.binding.response.kind === "operation-handle"
                    ? "application/json"
                    : request.capability.output.type === "binary"
                      ? "*/*"
                      : "application/json",
        });
        try {
            const response = await withAbort(async () => {
                const result = await this.options.network.exchange(exchange);
                if (signal.aborted) {
                    void result.body?.cancel(signal.reason).catch(() => undefined);
                    throw signal.reason;
                }
                return result;
            }, signal);
            const decoded = await readCapabilityHttpResponse(request, prepared, response, {
                abort,
                signal,
                firstByteTimeout,
                maxResponseBytes: this.options.maxResponseBytes,
                maxBinaryResponseBytes: this.options.maxBinaryResponseBytes,
                inactivityTimeoutMs: this.options.inactivityTimeoutMs,
            });
            try {
                return decode(request.capability, request.binding, decoded, request.requestId);
            } catch (cause) {
                void decoded.stream?.cancel().catch(() => undefined);
                throw cause;
            }
        } catch (cause) {
            if (request.binaryBody && !request.binaryBody.stream.locked) {
                void request.binaryBody.stream.cancel(cause).catch(() => undefined);
            }
            if (signal.aborted) {
                throw signal.reason;
            }
            abort.abort(cause);
            if (cause instanceof SourceGatewayError) {
                throw cause;
            }
            throw new SourceGatewayError(
                "invalid_source_response",
                "Source HTTP exchange failed or returned an invalid response",
                { cause },
            );
        } finally {
            clearTimeout(firstByteTimeout);
        }
    }
}
function bound(value: number) {
    if (!Number.isSafeInteger(value) || value <= 0) {
        throw new TypeError("Source transport bounds must be positive safe integers");
    }
    return value;
}

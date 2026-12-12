import { readCapabilityHttpResponse } from "./readHttpResponse";
import { httpTransportRequest } from "../route/bindings";
import { decodeHttpResponse, validateHttpResponse } from "../response/validate";
import type {
    GatewayHttpTransportRequest,
    GatewayHttpTransportResponse,
} from "cms-gateway/invocation/http/route/interfaces";
import { MAX_GATEWAY_JSON_BYTES } from "cms-gateway/invocation/core/snapshotInvocation";
import type {
    GatewayTransport,
    GatewayTransportRequest,
    GatewayTransportResponse,
} from "cms-gateway/invocation/interfaces/Invocation";
import {
    buildPreparedHttpInvocation,
    type PreparedHttpInvocation,
} from "cms-gateway/invocation/http/transport/buildHttpInvocation";
import { withAbort } from "cms-gateway/invocation/http/transport/withAbort";

export interface GatewayHttpExchange extends PreparedHttpInvocation {
    /** All admitted input header mappings, including omitted optional properties. */
    readonly boundHeaderNames?: readonly string[];
    readonly requestContext?: GatewayTransportRequest["requestContext"];
    readonly onDispatch?: () => void;
    readonly authorityReads?: GatewayTransportRequest["authorityReads"];
    readonly requestId: string;
    readonly installationId?: string;
    readonly providerTokenRef: string;
    readonly authentication:
        | { readonly kind: "provider-control" }
        | {
              readonly kind: "capability";
              readonly trace?: GatewayTransportRequest["trace"];
              readonly instanceId: string;
              readonly contractId: string;
              readonly contractVersion: string;
              readonly capabilityId: string;
              readonly subjectId?: string;
              readonly actorKind?: GatewayTransportRequest["actorKind"];
              readonly systemServiceId?: string;
              readonly eventCausation?: readonly string[];
              readonly sourceInstallationId?: string;
              readonly sourceCredentialFingerprint?: string;
              readonly rootRequestId?: string;
              readonly delegation?: GatewayTransportRequest["delegation"];
          };
    readonly delegated?: GatewayTransportRequest["delegated"];
    readonly idempotencyKey?: string;
    readonly actorCredential?: GatewayTransportRequest["actorCredential"];
    readonly signal: AbortSignal;
    readonly accept?: string;
}

/** The host network adapter enforces target DNS/IP policy and never follows redirects. */
export interface GatewayHttpNetwork {
    exchange(request: GatewayHttpExchange): Promise<Response>;
}

export interface HttpGatewayTransportOptions {
    readonly network: GatewayHttpNetwork;
    readonly maxResponseBytes?: number;
    readonly maxBinaryResponseBytes?: number;
    readonly firstByteTimeoutMs?: number;
    readonly inactivityTimeoutMs?: number;
}

export class HttpGatewayTransport implements GatewayTransport {
    readonly #network: GatewayHttpNetwork;
    readonly #maxResponseBytes: number;
    readonly #maxBinaryResponseBytes: number;
    readonly #timeoutMs: number;
    readonly #inactivityTimeoutMs: number;

    constructor(options: HttpGatewayTransportOptions) {
        this.#network = options.network;
        this.#maxResponseBytes = positiveBound(options.maxResponseBytes ?? MAX_GATEWAY_JSON_BYTES, "maxResponseBytes");
        this.#maxBinaryResponseBytes = positiveBound(
            options.maxBinaryResponseBytes ?? 10 * 1024 * 1024 * 1024,
            "maxBinaryResponseBytes",
        );
        this.#timeoutMs = positiveBound(options.firstByteTimeoutMs ?? 15_000, "firstByteTimeoutMs");
        this.#inactivityTimeoutMs = positiveBound(options.inactivityTimeoutMs ?? 15_000, "inactivityTimeoutMs");
    }

    async send(value: GatewayTransportRequest): Promise<GatewayTransportResponse> {
        return this.sendDecoded(value, validateHttpResponse);
    }

    /** Wire validation only; the core retains sole responsibility for schema projection. */
    async sendForGateway(value: GatewayTransportRequest): Promise<GatewayTransportResponse> {
        return this.sendDecoded(value, decodeHttpResponse);
    }

    private async sendDecoded(
        value: GatewayTransportRequest,
        decode: typeof validateHttpResponse,
    ): Promise<GatewayTransportResponse> {
        const request = httpTransportRequest(value);
        const response = await this.exchange(request);
        try {
            return decode(request.capability, request.binding, response, request.requestId);
        } catch (error) {
            await response.stream?.cancel().catch(() => undefined);
            throw error;
        }
    }

    private async exchange(request: GatewayHttpTransportRequest): Promise<GatewayHttpTransportResponse> {
        const prepared = buildPreparedHttpInvocation(request);
        const abort = new AbortController();
        const signal = request.signal ? AbortSignal.any([abort.signal, request.signal]) : abort.signal;
        const firstByteTimeout = setTimeout(
            () => abort.abort(new DOMException("Provider first byte timed out", "TimeoutError")),
            this.#timeoutMs,
        );
        const exchange: GatewayHttpExchange = {
            ...prepared,
            boundHeaderNames: request.binding.headers.map(({ wireName }) => wireName),
            ...(request.requestContext ? { requestContext: request.requestContext } : {}),
            ...(request.onDispatch ? { onDispatch: request.onDispatch } : {}),
            ...(request.authorityReads ? { authorityReads: request.authorityReads } : {}),
            requestId: request.requestId,
            installationId: request.installationId,
            providerTokenRef: request.providerTokenRef,
            authentication: {
                kind: "capability",
                ...(request.trace ? { trace: request.trace } : {}),
                instanceId: request.instanceId,

                contractId: request.release.contractId,
                contractVersion: request.release.version,
                capabilityId: request.capability.id,
                ...(request.delegation ? { delegation: request.delegation } : {}),
                ...(request.rootRequestId ? { rootRequestId: request.rootRequestId } : {}),
                ...(request.subjectId ? { subjectId: request.subjectId } : {}),
                ...(request.actorKind ? { actorKind: request.actorKind } : {}),
                ...(request.eventCausation ? { eventCausation: request.eventCausation } : {}),
                ...(request.systemServiceId ? { systemServiceId: request.systemServiceId } : {}),
                ...(request.sourceInstallationId
                    ? {
                          sourceInstallationId: request.sourceInstallationId,
                          sourceCredentialFingerprint: request.sourceCredentialFingerprint,
                      }
                    : {}),
            },
            ...(request.delegated ? { delegated: request.delegated } : {}),
            ...(request.idempotencyKey ? { idempotencyKey: request.idempotencyKey } : {}),
            ...(request.actorCredential ? { actorCredential: request.actorCredential } : {}),
            accept:
                request.binding.response.kind === "operation-handle"
                    ? "application/json"
                    : request.capability.output.type === "binary"
                      ? "*/*"
                      : "application/json",
            signal,
        };
        let response: Response;
        try {
            response = await withAbort(() => this.#network.exchange(exchange), signal);
        } catch (error) {
            clearTimeout(firstByteTimeout);
            throw error;
        }
        return readCapabilityHttpResponse(request, prepared, response, {
            abort,
            signal,
            firstByteTimeout,
            maxResponseBytes: this.#maxResponseBytes,
            maxBinaryResponseBytes: this.#maxBinaryResponseBytes,
            inactivityTimeoutMs: this.#inactivityTimeoutMs,
        });
    }
}

function positiveBound(value: number, name: string): number {
    if (!Number.isSafeInteger(value) || value <= 0) {
        throw new TypeError(`${name} must be a positive safe integer`);
    }
    return value;
}

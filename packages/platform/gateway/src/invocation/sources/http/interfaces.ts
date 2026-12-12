import type { TraceContext } from "@bernouy/logging";
import type { SourceGatewayRoute } from "../interfaces";
import type {
    SourceInvocationActor,
    SourceInvocationOrigin,
    SourceInvocationClaims,
} from "cms-gateway/protocol/source/interfaces";
import type {
    PreparedHttpInvocation,
    BoundHttpInvocation,
} from "cms-gateway/invocation/http/transport/buildHttpInvocation";
import type { GatewayRequestContext } from "cms-gateway/protocol/http/requestContext";
import type { GatewayActorCredential } from "cms-gateway/protocol/TrustedCapabilityEffects";

export interface SourceTransportRequest {
    readonly route: SourceGatewayRoute;
    readonly requestId: string;
    readonly capabilityId: string;
    readonly bindingId?: string;
    readonly bindingTransport?: string;
    readonly actor: SourceInvocationActor;
    readonly input: Readonly<Record<string, unknown>>;
    readonly binaryBody?: BoundHttpInvocation["binaryBody"];
    readonly signal?: AbortSignal;
    readonly onDispatch?: () => void;
    readonly authorizeDispatch?: () => Promise<void>;
    readonly requestContext?: GatewayRequestContext;
    readonly trace?: TraceContext;
    readonly eventCausation?: readonly string[];
    readonly origin?: SourceInvocationOrigin;
    readonly rootRequestId?: string;
    readonly connectionId?: string;
    readonly delegation?: SourceInvocationClaims["delegation"];
    readonly leaseExpiresAt?: number;
    readonly idempotencyKey?: string;
    readonly actorCredential?: GatewayActorCredential;
    readonly metadataOnly?: boolean;
}
/** Native claims and symbolic credentials are trusted host inputs, never authored application headers. */
export interface SourceHttpExchange extends PreparedHttpInvocation {
    readonly bodyLimit: number;
    readonly claims: SourceInvocationClaims;
    readonly credentialRef: string;
    readonly boundHeaderNames: readonly string[];
    readonly signal: AbortSignal;
    readonly onDispatch?: () => void;
    readonly authorizeDispatch?: () => Promise<void>;
    readonly requestContext?: GatewayRequestContext;
    readonly idempotencyKey?: string;
    readonly actorCredential?: GatewayActorCredential;
    readonly accept: string;
}
export interface SourceHttpNetwork {
    exchange(value: SourceHttpExchange): Promise<Response>;
}
export interface SourceHttpTransportOptions {
    readonly network: SourceHttpNetwork;
    readonly maxResponseBytes?: number;
    readonly maxBinaryResponseBytes?: number;
    readonly firstByteTimeoutMs?: number;
    readonly inactivityTimeoutMs?: number;
    readonly nowSeconds?: () => number;
}

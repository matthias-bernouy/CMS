import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import type {
    SourceInvocationActor,
    SourceDelegatedInvocationOrigin,
    SourceInvocationClaims,
} from "cms-gateway/protocol/source/interfaces";
import type { GatewayActorCredential } from "cms-gateway/protocol/TrustedCapabilityEffects";
import type { GatewayRequestContext } from "cms-gateway/protocol/http/requestContext";
import type { TraceContext } from "@bernouy/logging";
import type { SourceGatewayRoute } from "../../interfaces";
import type { GatewayTransportResponse, GatewayResult } from "cms-gateway/invocation/interfaces/Invocation";

/** Host-authenticated identities. Browser subject IDs remain CMS identities until dispatch. */
export type SourceGatewayActor =
    | Exclude<SourceInvocationActor, { kind: "user" | "administrator" }>
    | Readonly<{ kind: "user" | "administrator"; subjectId: string; authorizationRevision?: number }>;

export interface SourceTargetPin {
    readonly authorityId: string;
    readonly source: SourceReference;
    readonly requested: SourceReference;
    readonly installationId: string;
    readonly authorityDigest: string;
    readonly runtimeInstanceId: string;
    readonly accountId: string;
    readonly endpoint: string;
}
export interface SourceBinaryBody {
    readonly stream: ReadableStream<Uint8Array>;
    readonly contentType?: string;
    readonly contentLength?: number;
}
export interface SourceGatewayInvocation extends SourceScope {
    readonly sourceId: string;
    readonly capabilityId: string;
    readonly input: unknown;
    readonly actor: SourceGatewayActor;
    readonly bindingId?: string;
    readonly bindingTransport?: string;
    readonly binaryBody?: SourceBinaryBody;
    readonly idempotencyKey?: string;
    readonly actorCredential?: GatewayActorCredential;
    readonly metadataOnly?: boolean;
    readonly signal?: AbortSignal;
    readonly requestContext?: GatewayRequestContext;
    readonly trace?: TraceContext;
    readonly eventCausation?: readonly string[];
    readonly expectedTarget?: SourceTargetPin;
    /** Requires a native delegation authority; machine authority never implies a browser delegation. */
    readonly delegationTicket?: string;
}
export interface SourceGatewayDispatch
    extends Omit<SourceGatewayInvocation, "actor" | "input" | "expectedTarget" | "delegationTicket"> {
    readonly route: SourceGatewayRoute;
    readonly actor: SourceInvocationActor;
    readonly input: Readonly<Record<string, unknown>>;
    readonly requestId: string;
    readonly origin?: SourceDelegatedInvocationOrigin;
    readonly rootRequestId?: string;
    readonly delegation?: SourceInvocationClaims["delegation"];
    /** Trusted parent deadline; never accepted from an invocation's public JSON. */
    readonly leaseExpiresAt?: number;
    /** A trusted transport calls this after its final asynchronous preparation and before dispatch. */
    authorizeDispatch(): Promise<void>;
    onDispatch(): void;
}
export interface SourceGatewayTransport {
    sendForGateway(value: SourceGatewayDispatch): Promise<GatewayTransportResponse>;
}
export interface SourceGatewayInvoker {
    invoke(value: SourceGatewayInvocation): Promise<GatewayResult>;
}
/** Host-authenticated receiver intent. Inspection does not validate framing/input or create an execution permit. */
export type SourceCapabilityAuthorityRequest = Pick<
    SourceGatewayInvocation,
    "instanceId" | "siteId" | "sourceId" | "capabilityId" | "actor" | "bindingId" | "bindingTransport"
> &
    Readonly<{ expectedTarget: SourceTargetPin }>;

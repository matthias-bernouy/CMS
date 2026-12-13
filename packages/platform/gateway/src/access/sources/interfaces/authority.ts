import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceGatewayRoute, SourceGatewayRouteResolver } from "cms-gateway/invocation/sources/interfaces";
import type { SourceInvocationOrigin, SourceDelegatedInvocationOrigin } from "cms-gateway/protocol/source/interfaces";
import type { SourceGatewayActor, SourceTargetPin } from "cms-gateway/invocation/sources/core/interfaces/invocation";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { SourceDelegationActor, SourceDelegationStore } from "./delegation";

export interface SourceDelegationIssue {
    readonly route: SourceGatewayRoute;
    readonly actor: SourceDelegationActor;
    readonly requestId: string;
    readonly capabilityId: string;
    readonly deadline: number;
}
export interface SourceDelegationCall extends SourceScope {
    readonly ticket: string;
    readonly origin: SourceInvocationOrigin;
    readonly sourceId: string;
    readonly capabilityId: string;
}
/** Host-verified receiver intent only. This cannot replace the opaque ticket required for a live delegated call. */
export interface SourceDelegationReceiverIntent extends SourceScope {
    readonly origin: SourceDelegatedInvocationOrigin;
    readonly actor: SourceDelegationActor;
    readonly target: SourceTargetPin;
    readonly capabilityId: string;
}
export interface SourceDelegationLease {
    readonly ticket: string;
    readonly expiresAt: number;
    /** Local authority closure; project only ticket/expiry into signed wire claims. */
    assertCurrent(): Promise<void>;
}
/** Local proof; consume its request budget once at the final network fence. Never serialize it. */
export interface SourceDelegationProof {
    readonly actor: SourceDelegationActor;
    readonly origin: SourceInvocationOrigin;
    readonly rootRequestId: string;
    readonly root: Pick<SourceDelegatedInvocationOrigin, "requested" | "capabilityId">;
    readonly expiresAt: number;
    readonly target: SourceGatewayRoute;
    assertCurrent(): Promise<void>;
    consume(bytes: number): Promise<void>;
}
export interface SourceDelegationAuthorityPort {
    issue(value: SourceDelegationIssue): Promise<SourceDelegationLease | null>;
    authorize(value: SourceDelegationCall): Promise<SourceDelegationProof>;
    close(value: SourceScope & { ticket: string; requestId: string }): Promise<void>;
}
export interface SourceDelegationAuthorityOptions {
    readonly scope: SourceScope;
    readonly routes: SourceGatewayRouteResolver;
    readonly store: SourceDelegationStore;
    /** Returns the same browser identity/kind with its mandatory current authorization revision. */
    inspectActor(actor: SourceDelegationActor): Promise<SourceDelegationActor | null>;
    /** Fresh host-owned reverse credential fingerprint for this exact scoped Source installation. */
    credentialFingerprint(route: SourceGatewayRoute): Promise<string | null>;
    authorize(actor: SourceGatewayActor, capability: CapabilityDefinition, route: SourceGatewayRoute): Promise<boolean>;
    readonly now?: () => number;
}

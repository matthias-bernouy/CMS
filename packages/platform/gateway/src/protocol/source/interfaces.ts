import type { TraceContext } from "@bernouy/logging";
import type { SourceReference, ResolvedSource } from "@bernouy/ulvia-sources";
import type { SourceScope, SourceInstallation, StoredSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";

export interface SourceInvocationOrigin {
    readonly source: SourceReference;
    readonly installationId: string;
    readonly credentialFingerprint: string;
}
/** Durable signed provenance for a browser delegation, independent of the short-lived onward ticket. */
export interface SourceDelegatedInvocationOrigin extends SourceInvocationOrigin {
    readonly requested: SourceReference;
    readonly capabilityId: string;
}
export type SourceInvocationActor =
    | Readonly<{ kind: "anonymous" }>
    | Readonly<{ kind: "user" | "administrator"; subjectId: string }>
    | Readonly<{ kind: "system"; serviceId: string }>
    | (Readonly<{ kind: "source" }> & SourceInvocationOrigin);

/** Signed transport authority issued by the CMS, independent from runtime build reports. */
export interface SourceInvocationClaims extends SourceScope {
    readonly protocol: "ulvia-source-invocation/v1";
    readonly requestId: string;
    readonly runtimeInstanceId: string;
    readonly accountId: string;
    readonly installationId: string;
    readonly authorityDigest: string;
    readonly source: SourceReference;
    readonly requested: SourceReference;
    readonly capabilityId: string;
    readonly binding: Readonly<{ id: string; transport: "http" }>;
    readonly actor: SourceInvocationActor;
    readonly issuedAt: number;
    readonly expiresAt: number;
    readonly trace?: TraceContext;
    readonly eventCausation?: readonly string[];
    readonly connectionId?: string;
    /** Set together for an invocation relayed under the original browser actor. */
    readonly origin?: SourceDelegatedInvocationOrigin;
    readonly rootRequestId?: string;
    /** Opaque CMS-issued lease for onward delegation, never executable authority by itself. */
    readonly delegation?: Readonly<{ ticket: string; expiresAt: number }>;
}

export interface SourceReceiverScope extends SourceScope {
    readonly authorityId: string;
    readonly runtimeInstanceId: string;
    readonly accountId: string;
}
export interface SourceInvocationTarget {
    readonly claims: SourceInvocationClaims;
    readonly installation: SourceInstallation;
    readonly capability: CapabilityDefinition;
    readonly owner: SourceReference;
}
export interface SourceInvocationVerifier {
    readonly source: ResolvedSource;
    /** Scope/code preflight before mutable state IO; signature verification must already have succeeded. */
    checkClaims(value: unknown, nowSeconds: number): SourceInvocationClaims;
    /** Signature verification and host authorization are separate mandatory boundaries. */
    check(value: unknown, current: StoredSourceInstallation, nowSeconds: number): SourceInvocationTarget;
    /** Trusted persisted intent only: ignores transport expiry, requires separate fresh worker authorization. */
    checkRecorded(value: unknown, current: StoredSourceInstallation, nowSeconds: number): SourceInvocationTarget;
    /** Static persisted-intent preflight; this is neither wire authentication nor a current execution grant. */
    checkRecordedClaims(value: unknown, nowSeconds: number): SourceInvocationClaims;
}

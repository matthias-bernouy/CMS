import type { SourceScope, SourceSelectionStateHead } from "@bernouy/ulvia-sources/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import type { SourceGatewayActor, SourceTargetPin } from "cms-gateway/invocation/sources/core/interfaces/invocation";

export type SourceDelegationActor = Extract<SourceGatewayActor, { kind: "anonymous" | "user" | "administrator" }>;
/** Hash-only immutable root evidence; mutable quota counters are owned by the store. */
export interface SourceDelegationRecord extends SourceScope {
    readonly format: "ulvia-source-delegation/v1";
    readonly hash: string;
    readonly requestId: string;
    readonly target: SourceTargetPin;
    readonly owner: SourceReference;
    readonly capabilityId: string;
    readonly selectionState: SourceSelectionStateHead;
    readonly actor: SourceDelegationActor;
    readonly credentialFingerprint: string;
    readonly createdAt: number;
    readonly expiresAt: number;
}
export interface SourceDelegationReference extends SourceScope {
    readonly hash: string;
}
export interface SourceDelegationStore {
    create(record: SourceDelegationRecord, now: number): Promise<boolean>;
    get(reference: SourceDelegationReference, now: number): Promise<SourceDelegationRecord | null>;
    consume(reference: SourceDelegationReference, now: number, bytes: number): Promise<boolean>;
    close(reference: SourceDelegationReference, requestId: string): Promise<void>;
}

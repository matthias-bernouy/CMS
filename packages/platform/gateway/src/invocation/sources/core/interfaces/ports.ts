import type {
    SourceGatewayActor,
    SourceTargetPin,
    SourceGatewayInvocation,
    SourceGatewayTransport,
} from "./invocation";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { SchemaDescriptor } from "@bernouy/ulvia-sources/language/schema";
import type { SourceGatewayRoute, SourceGatewayRouteResolver } from "../../interfaces";
import type {
    SourceDelegationAuthorityPort,
    SourceDelegationProof,
} from "cms-gateway/access/sources/interfaces/authority";
import type { SourceDelegatedInvocationOrigin } from "cms-gateway/protocol/source/interfaces";

export interface SourceIdentityService {
    /** Host-owned authority ID preserves existing aliases across Sources, sites and installations. */
    getOrCreate(scope: Readonly<{ authorityId: string }>, cmsSubjectId: string): Promise<string>;
}
export interface SourceCommandAuditEvent extends SourceScope {
    readonly id: string;
    readonly requestId: string;
    readonly occurredAt: string;
    readonly source: SourceReference;
    readonly requested: SourceReference;
    readonly owner: SourceReference;
    readonly installationId: string;
    readonly capabilityId: string;
    readonly actor: SourceGatewayActor;
    readonly origin?: SourceDelegatedInvocationOrigin;
    readonly rootRequestId?: string;
    readonly stage: "started" | "rejected" | "completed" | "declared-error" | "outcome-unknown";
    readonly status?: number;
    readonly errorCode?: string;
}
export interface SourceCommandAuditStore {
    append(event: SourceCommandAuditEvent): Promise<void>;
}
export interface SourceSchemaVersions {
    /** Seal by tenant/authority/installation/declaring Source/resolver/resource/version, excluding release/build/credential and actor revisions. */
    seal(
        value: Readonly<
            SourceScope & {
                actor: SourceGatewayActor;
                target: SourceTargetPin & { capabilityId: string; owner: SourceReference };
                descriptor: SchemaDescriptor;
            }
        >,
    ): Promise<void>;
}
export interface SourceGatewayOptions {
    readonly scope: SourceScope;
    readonly routes: SourceGatewayRouteResolver;
    readonly transport: SourceGatewayTransport;
    /** Rechecks live host activity, membership and capability grants; Source actors also need current credentials. */
    authorize(actor: SourceGatewayActor, capability: CapabilityDefinition, route: SourceGatewayRoute): Promise<boolean>;
    readonly identities?: SourceIdentityService;
    readonly commandAudit?: SourceCommandAuditStore;
    readonly delegations?: SourceDelegationAuthorityPort;
    readonly schemaVersions?: SourceSchemaVersions;
    readonly requestId?: () => string;
    readonly now?: () => string;
    readonly commandSettled?: (sourceId: string, capabilityId: string) => void;
}
export interface SourceAuthorizedInvocation {
    readonly invocation: SourceGatewayInvocation;
    readonly route: SourceGatewayRoute;
    readonly owner: SourceReference;
    readonly capability: CapabilityDefinition;
    readonly origin?: SourceGatewayRoute;
    readonly delegation?: SourceDelegationProof;
}

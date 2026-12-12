import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import type { ProviderInvocationClaims } from "@bernouy/cms-gateway/protocol";

/** Private execution serialization retains reviewed authority/receipt labels, never an old wire reader. */
export function executionClaims(claims: SourceInvocationClaims, resource: boolean): ProviderInvocationClaims {
    const actor = claims.actor;
    const origin = actor.kind === "source" ? actor : claims.origin;
    return Object.freeze({
        version: 1,
        requestId: claims.requestId,
        // Native CMS scope separates tenants sharing one remote runtime audience.
        instanceId: claims.instanceId,
        contractId: claims.requested.sourceId,
        contractVersion: claims.requested.version,
        capabilityId: claims.capabilityId,
        issuedAt: claims.issuedAt,
        expiresAt: claims.expiresAt,
        ...(resource && ["anonymous", "user", "administrator"].includes(actor.kind)
            ? { actorKind: actor.kind as "anonymous" | "user" | "administrator" }
            : {}),
        ...(actor.kind === "user" || actor.kind === "administrator" ? { subjectId: actor.subjectId } : {}),
        ...(actor.kind === "system" ? { systemServiceId: actor.serviceId } : {}),
        ...(origin ? { sourceInstallationId: origin.installationId } : {}),
        ...(claims.rootRequestId ? { rootRequestId: claims.rootRequestId } : {}),
        ...(claims.connectionId ? { connectionId: claims.connectionId } : {}),
        ...(claims.delegation
            ? { delegationTicket: claims.delegation.ticket, delegationExpiresAt: claims.delegation.expiresAt }
            : {}),
        ...(claims.trace ? { trace: claims.trace } : {}),
        ...(claims.eventCausation ? { eventCausation: claims.eventCausation } : {}),
    });
}

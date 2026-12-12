import type { ProviderCapabilityInvocationContext } from "./registry";
import { parseSourceInvocationClaims } from "cms-gateway/protocol/source/claims";

/** Durable identity excludes leases, release pins and rotated credentials. Authentication is host-owned. */
export function executionPrincipal(context: ProviderCapabilityInvocationContext, capabilityId: string) {
    const principal = {
        actorKind: context.actorKind ?? null,
        subjectId: context.subjectId ?? null,
        systemServiceId: context.systemServiceId ?? null,
        sourceInstallationId: context.sourceInstallationId ?? null,
        connectionId: context.connectionId ?? null,
    };
    if (!context.sourceInvocation) {
        return Object.freeze(principal);
    }
    const claims = parseSourceInvocationClaims(context.sourceInvocation);
    const actor = claims.actor;
    const origin = actor.kind === "source" ? actor : claims.origin;
    if (
        claims.instanceId !== context.invocation?.instanceId ||
        claims.siteId !== context.siteId ||
        claims.requestId !== context.requestId ||
        claims.requested.sourceId !== context.invocation.contractId ||
        claims.requested.version !== context.contractVersion ||
        claims.capabilityId !== capabilityId ||
        (context.actorKind !== undefined && context.actorKind !== actor.kind) ||
        principal.subjectId !== (actor.kind === "user" || actor.kind === "administrator" ? actor.subjectId : null) ||
        principal.systemServiceId !== (actor.kind === "system" ? actor.serviceId : null) ||
        principal.sourceInstallationId !== (origin?.installationId ?? null) ||
        principal.connectionId !== (claims.connectionId ?? null) ||
        context.rootRequestId !== claims.rootRequestId
    ) {
        throw new TypeError("Native durable principal disagrees with authenticated invocation provenance");
    }
    // Keep predecessor browser fingerprints exact. An ambiguous predecessor machine receipt must conflict.
    return Object.freeze({ ...principal, ...(origin ? { sourceId: origin.source.sourceId } : {}) });
}

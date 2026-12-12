import type { SourceGatewayRoute } from "cms-gateway/invocation/sources/interfaces";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { SourceDelegationActor, SourceDelegationRecord } from "../interfaces/delegation";
import { sourceCapabilityGranted } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { sourceTarget } from "cms-gateway/invocation/sources/core/authorization";
import { gatewayActor } from "cms-gateway/invocation/sources/core/capture/actor";
import { SourceGatewayError } from "cms-gateway/invocation/sources/errors";

export function delegationDenied(): never {
    throw new SourceGatewayError("not_authorized", "Native Source delegation authority was refused");
}
export function delegationActor(value: unknown): SourceDelegationActor {
    const actor = gatewayActor(parseStrictJson(canonicalizeIJson(value), 4096, 6));
    if (actor.kind !== "anonymous" && actor.kind !== "user" && actor.kind !== "administrator") {
        return delegationDenied();
    }
    return actor;
}
function actorMayDelegate(actor: SourceDelegationActor, capability: CapabilityDefinition): boolean {
    return (
        !(capability.access === "authenticated" && actor.kind === "anonymous") &&
        !(capability.access === "admin" && actor.kind !== "administrator")
    );
}
export function grantedDelegationCapability(route: SourceGatewayRoute, id: string, actor: SourceDelegationActor) {
    const resolved = route.capabilities.find(({ definition }) => definition.id === id);
    if (
        !resolved ||
        !actorMayDelegate(actor, resolved.definition) ||
        !sourceCapabilityGranted(route.grants, {
            source: sourceTarget(route).source,
            requested: route.requested,
            owner: resolved.owner,
            installationId: route.selection.installationId,
            capabilityId: id,
            effect: resolved.definition.behavior.effect,
            sensitive: resolved.definition.behavior.sensitive,
            access: resolved.definition.access,
        })
    ) {
        return delegationDenied();
    }
    return resolved;
}
export function sourceDelegationAllows(
    source: SourceGatewayRoute,
    from: CapabilityDefinition,
    target: SourceGatewayRoute,
    to: CapabilityDefinition,
): boolean {
    const policy = source.source.release.delegation;
    return (
        !!policy &&
        (policy.sources.includes("*") || policy.sources.includes(from.id)) &&
        !(from.behavior.effect === "query" && to.behavior.effect !== "query") &&
        policy.allow.some(
            (rule) =>
                (rule.sourceId === "*" || rule.sourceId === target.requested.sourceId) &&
                (rule.capabilityId === "*" || rule.capabilityId === to.id) &&
                (rule.effect === "*" || rule.effect === to.behavior.effect) &&
                (rule.sensitive === undefined || rule.sensitive === to.behavior.sensitive),
        )
    );
}
export function matchesDelegationRoot(record: SourceDelegationRecord, route: SourceGatewayRoute): boolean {
    return (
        canonicalizeIJson(record.target) === canonicalizeIJson(sourceTarget(route)) &&
        canonicalizeIJson(record.selectionState) === canonicalizeIJson(route.selectionState) &&
        route.capabilities.some(
            ({ owner, definition }) =>
                definition.id === record.capabilityId && canonicalizeIJson(owner) === canonicalizeIJson(record.owner),
        )
    );
}

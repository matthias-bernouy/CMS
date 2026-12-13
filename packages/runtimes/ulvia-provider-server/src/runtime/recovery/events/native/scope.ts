import { EventsError } from "@bernouy/cms-events";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { SourceGatewayRoute } from "@bernouy/cms-gateway/source";
import type { SourceInvocationOrigin } from "@bernouy/cms-gateway/source/protocol";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";

export function nativeEventScope(
    gateway: Pick<
        Awaited<ReturnType<typeof createNativeSourceGateway>>,
        "scope" | "routes" | "identities" | "inspectActor"
    >,
    authorityId: string,
) {
    const scope = gateway.scope;
    const context = (value: ProviderCapabilityInvocationContext, receiverId = "ulvia/cms.events") => {
        const claims = value.sourceInvocation;
        if (
            !claims ||
            claims.instanceId !== scope.instanceId ||
            claims.siteId !== scope.siteId ||
            value.providerId !== authorityId ||
            value.siteId !== scope.siteId ||
            value.controlAuthority ||
            claims.source.sourceId !== receiverId
        ) {
            throw new EventsError("FORBIDDEN");
        }
        return claims;
    };
    const route = async (namespace: string, installationId?: string) => {
        const selected = await gateway.routes.resolve(scope, namespace);
        if (
            !selected ||
            (installationId && selected.installation.installation.id !== installationId) ||
            !(await gateway.routes.isCurrent(selected))
        ) {
            throw new EventsError("FORBIDDEN");
        }
        return selected;
    };
    const assertOrigin = (selected: SourceGatewayRoute, origin: SourceInvocationOrigin) => {
        if (
            selected.installation.installation.id !== origin.installationId ||
            canonicalizeIJson(selected.installation.installation.approval.source) !== canonicalizeIJson(origin.source)
        ) {
            throw new EventsError("FORBIDDEN");
        }
    };
    const origin = (value: ProviderCapabilityInvocationContext) => {
        const claims = context(value);
        if (claims.actor.kind === "source") {
            return claims.actor;
        }
        if (
            claims.origin &&
            (claims.actor.kind === "user" || claims.actor.kind === "administrator" || claims.actor.kind === "anonymous")
        ) {
            return claims.origin;
        }
        throw new EventsError("FORBIDDEN");
    };
    const owned = async (value: ProviderCapabilityInvocationContext, namespace: string) => {
        const actor = origin(value);
        const selected = await route(namespace, actor.installationId);
        assertOrigin(selected, actor);
        return { siteId: scope.siteId, installationId: actor.installationId, namespace };
    };
    const administrator = async (value: ProviderCapabilityInvocationContext) => {
        const claims = context(value);
        if (claims.actor.kind !== "administrator" || claims.origin || claims.rootRequestId) {
            throw new EventsError("FORBIDDEN");
        }
        const subjectId = await gateway.identities.resolve({ authorityId }, claims.actor.subjectId);
        if (
            !subjectId ||
            (await gateway.inspectActor({ kind: "administrator", subjectId }))?.kind !== "administrator"
        ) {
            throw new EventsError("FORBIDDEN");
        }
        return subjectId;
    };
    return { context, route, assertOrigin, origin, owned, administrator };
}

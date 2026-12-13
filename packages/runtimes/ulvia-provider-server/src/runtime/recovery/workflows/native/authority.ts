import { WorkflowError } from "@bernouy/workflows";
import type { WorkflowAuthority } from "@bernouy/workflows";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";

export function nativeWorkflowAuthority(
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    authorityId: string,
): WorkflowAuthority {
    const sourceId = "ulvia/cms.workflows";
    const contextClaims = async (context: ProviderCapabilityInvocationContext) => {
        const claims = context.sourceInvocation;
        if (
            !claims ||
            claims.instanceId !== gateway.scope.instanceId ||
            claims.siteId !== gateway.scope.siteId ||
            context.siteId !== gateway.scope.siteId ||
            context.providerId !== authorityId ||
            context.controlAuthority ||
            claims.source.sourceId !== sourceId ||
            claims.requested.sourceId !== sourceId
        ) {
            throw new WorkflowError("FORBIDDEN");
        }
        const route = await gateway.routes.resolve(gateway.scope, sourceId);
        if (
            !route ||
            claims.installationId !== route.selection.installationId ||
            canonicalizeIJson(claims.source) !== canonicalizeIJson(route.installation.installation.approval.source) ||
            claims.runtimeInstanceId !== route.installation.installation.runtimeInstanceId ||
            !(await gateway.routes.isCurrent(route))
        ) {
            throw new WorkflowError("FORBIDDEN");
        }
        return claims;
    };
    const assertAdministrator = async (subjectId: string) => {
        try {
            const current = await gateway.inspectActor({ kind: "administrator", subjectId });
            if (current?.kind !== "administrator") {
                throw new WorkflowError("FORBIDDEN");
            }
        } catch (error) {
            throw error instanceof WorkflowError ? error : new WorkflowError("CORE_UNAVAILABLE");
        }
    };
    return {
        assertAdministrator,
        async administrator(context, input) {
            const claims = await contextClaims(context);
            if (claims.actor.kind !== "administrator" || claims.origin || claims.rootRequestId) {
                throw new WorkflowError("FORBIDDEN");
            }
            try {
                gateway.acceptedInvocations.assert(claims, input);
            } catch {
                throw new WorkflowError("FORBIDDEN");
            }
            const subjectId = await gateway.identities.resolve({ authorityId }, claims.actor.subjectId);
            if (!subjectId) {
                throw new WorkflowError("FORBIDDEN");
            }
            await assertAdministrator(subjectId);
            return subjectId;
        },
        async callAncestry(context) {
            return (await contextClaims(context)).eventCausation ?? [];
        },
        async assertEventDelivery(context, event) {
            const claims = await contextClaims(context);
            try {
                gateway.acceptedInvocations.assert(claims, event);
            } catch {
                throw new WorkflowError("FORBIDDEN");
            }
            if (
                claims.actor.kind !== "system" ||
                claims.actor.serviceId !== "cms-events-delivery" ||
                claims.origin ||
                claims.rootRequestId ||
                event.consumerContractId !== sourceId
            ) {
                throw new WorkflowError("FORBIDDEN");
            }
        },
    };
}

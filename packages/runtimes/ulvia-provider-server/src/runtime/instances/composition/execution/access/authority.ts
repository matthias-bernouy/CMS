import { executionOwnerKey } from "./sources";
import { SystemJobError } from "@bernouy/system-jobs";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { ExecutionGateway } from "./sources";

type Gateway = ExecutionGateway;
/** Source ownership comes only from the verified Gateway context and current approval. */
export function executionAuthority(
    gateway: Gateway,
    instanceId: string,
    providerId: string,
    contractId: string,
    assertHost: () => void,
) {
    const current = async (context: ProviderCapabilityInvocationContext) => {
        assertHost();
        if (
            context.siteId !== gateway.siteId ||
            context.providerId !== providerId ||
            context.invocation?.instanceId !== instanceId ||
            context.invocation.contractId !== contractId ||
            !context.invocation.bindingId ||
            context.sourceInvocation?.actor.kind !== "source" ||
            context.sourceInvocation.actor.installationId !== context.sourceInstallationId ||
            !context.sourceInstallationId ||
            context.subjectId ||
            context.rootRequestId ||
            context.systemServiceId ||
            context.controlAuthority ||
            context.delegation
        ) {
            throw new SystemJobError("FORBIDDEN");
        }
        const route = await gateway.routes.resolve(gateway.siteId, contractId);
        if (
            !route ||
            route.installation.installation.accountId !== instanceId ||
            route.installation.installation.authorityId !== providerId ||
            route.requested.version !== context.contractVersion ||
            !(await gateway.routes.isCurrent(route))
        ) {
            throw new SystemJobError("FORBIDDEN");
        }
        try {
            await gateway.assertCurrent(context, route, context.sourceInvocation.actor);
        } catch {
            throw new SystemJobError("FORBIDDEN");
        }
        return executionOwnerKey(
            context.sourceInvocation.actor.source.sourceId,
            context.sourceInvocation.actor.installationId,
        );
    };
    return {
        async current(context: ProviderCapabilityInvocationContext) {
            await current(context);
        },
        async owner(context: ProviderCapabilityInvocationContext) {
            const owner = await current(context);
            return JSON.stringify([instanceId, gateway.siteId, owner]);
        },
    };
}

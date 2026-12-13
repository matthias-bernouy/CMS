import { SystemJobError } from "@bernouy/system-jobs";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { createProviderGateway } from "../../../../gateway/createProviderGateway";

type Gateway = Awaited<ReturnType<typeof createProviderGateway>>;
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
            !context.connectionId ||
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
            route.installation.installation.providerId !== providerId ||
            route.requestedRelease.admission.release.version !== context.contractVersion ||
            !(await gateway.routes.isCurrent(route))
        ) {
            throw new SystemJobError("FORBIDDEN");
        }
        // Admission uses the exact incoming capability. Retained jobs remain tied to that approval.
        const capabilityId = context.invocation.capabilityId;
        if (
            !capabilityId ||
            !(await gateway.providers.authorize({
                sourceInstallationId: context.sourceInstallationId,
                targetInstallationId: route.selection.installationId,
                contractId,
                capabilityId,
                version: context.contractVersion,
            }))
        ) {
            throw new SystemJobError("FORBIDDEN");
        }
    };
    return {
        current,
        async owner(context: ProviderCapabilityInvocationContext) {
            await current(context);
            return JSON.stringify([instanceId, gateway.siteId, context.sourceInstallationId]);
        },
    };
}

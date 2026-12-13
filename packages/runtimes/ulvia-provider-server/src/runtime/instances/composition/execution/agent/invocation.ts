import { agentProtocol } from "@bernouy/agents";
import { isAgentContractId } from "./state/contracts";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
/** A root call may carry the Gateway-issued ticket for its children; an incoming delegated call has source/root provenance. */
export function isAgentRootInvocation(
    context: ProviderCapabilityInvocationContext,
    siteId: string,
    instanceId: string,
    providerId: string,
    now = Date.now(),
): boolean {
    if (
        context.siteId !== siteId ||
        context.providerId !== providerId ||
        context.invocation?.instanceId !== instanceId ||
        !isAgentContractId(context.invocation.contractId) ||
        !context.invocation.bindingId ||
        !context.subjectId ||
        context.sourceInstallationId ||
        context.systemServiceId ||
        context.controlAuthority ||
        context.rootRequestId
    ) {
        return false;
    }
    if (context.delegation) {
        return (
            (context.invocation.capabilityId === "runs.create" ||
                (context.invocation.capabilityId === "runs.start" &&
                    agentProtocol(context.contractVersion).durable &&
                    context.invocation.contractId === "ulvia/agents")) &&
            typeof context.delegation.ticket === "string" &&
            context.delegation.ticket.length >= 32 &&
            context.delegation.ticket.length <= 4096 &&
            Number.isSafeInteger(context.delegation.expiresAt) &&
            context.delegation.expiresAt > now &&
            context.delegation.expiresAt <= now + 15000
        );
    }
    return true;
}

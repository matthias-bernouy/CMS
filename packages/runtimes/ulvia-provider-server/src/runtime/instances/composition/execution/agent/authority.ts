import { agentProtocol } from "@bernouy/agents";
import { isAgentRootInvocation } from "./invocation";
import { validateTaskGrants, AgentError } from "@bernouy/agents";
import type { AgentTaskGrant, AgentAuthority } from "@bernouy/agents";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import { inspectDelegationActor } from "../../../../gateway/providers/authority/delegations";
import type { createProviderGateway } from "../../../../gateway/createProviderGateway";
import type { DelegationActor } from "@bernouy/cms-gateway/access/delegation";
import { retainedContext } from "@bernouy/system-jobs";
export type RetainedAgentAuthority = {
    context: ProviderCapabilityInvocationContext;
    pin: string;
    actor: DelegationActor;
    grants: AgentTaskGrant[] | null;
};
type Gateway = Awaited<ReturnType<typeof createProviderGateway>>;
export function agentAuthority(
    gateway: Gateway,
    instanceId: string,
    providerId: string,
    assertHost: () => void,
): AgentAuthority {
    const inspect = async (context: ProviderCapabilityInvocationContext) => {
        assertHost();
        if (!isAgentRootInvocation(context, gateway.siteId, instanceId, providerId)) {
            throw new AgentError("FORBIDDEN");
        }
        const subjectId = await gateway.identities.resolve({ providerId }, context.subjectId!);
        if (!subjectId) {
            throw new AgentError("FORBIDDEN");
        }
        const actor = await inspectDelegationActor(gateway.invoker, gateway.siteId, {
            kind: "administrator",
            subjectId,
        });
        const route = await gateway.routes.resolve(gateway.siteId, context.invocation!.contractId);
        if (
            actor?.kind !== "administrator" ||
            !route ||
            route.installation.installation.accountId !== instanceId ||
            route.installation.installation.providerId !== providerId ||
            route.requestedRelease.admission.release.version !== context.contractVersion ||
            !(await gateway.routes.isCurrent(route))
        ) {
            throw new AgentError("FORBIDDEN");
        }
        const pin = JSON.stringify([
            route.selection.installationId,
            route.requestedRelease.admission.digest,
            route.manifest.admission.digest,
        ]);
        return { actor, pin };
    };
    return {
        async administrator(context) {
            await inspect(context);
            return JSON.stringify([instanceId, context.subjectId]);
        },
        async retain(context, grants) {
            const state = await inspect(context);
            return JSON.stringify({
                ...state,
                grants:
                    grants === undefined &&
                    context.invocation?.contractId === "ulvia/agents" &&
                    agentProtocol(context.contractVersion).userRights
                        ? null
                        : validateTaskGrants(grants ?? []),
                context: JSON.parse(retainedContext(context)),
            });
        },
        async current(text) {
            const retained: RetainedAgentAuthority = JSON.parse(text);
            validateRetainedGrants(retained);
            const state = await inspect(retained.context);
            if (state.pin !== retained.pin || JSON.stringify(state.actor) !== JSON.stringify(retained.actor)) {
                throw new AgentError("FORBIDDEN");
            }
        },
    };
}

/** Null is an explicit user-rights scope, admitted only by the new exact contract. Missing scope refuses. */
export function validateRetainedGrants(retained: RetainedAgentAuthority) {
    if (retained.grants === null) {
        if (
            retained.context.invocation?.contractId !== "ulvia/agents" ||
            !agentProtocol(retained.context.contractVersion).userRights
        ) {
            throw new AgentError("FORBIDDEN");
        }
        return null;
    }
    return validateTaskGrants(retained.grants);
}

import type { createProviderGateway } from "../../../../../gateway/createProviderGateway";
export const agentContractIds = ["ulvia/agents", "ulvia/cms.agents"] as const;
export function isAgentContractId(value: unknown): value is (typeof agentContractIds)[number] {
    return agentContractIds.some((id) => id === value);
}
/** Prefer the new selected identity; old exact installations remain executable until an explicit transition. */
export async function selectedAgentRoute(
    gateway: Awaited<ReturnType<typeof createProviderGateway>>,
    instanceId: string,
    providerId: string,
) {
    for (const id of agentContractIds) {
        const route = await gateway.routes.resolve(gateway.siteId, id);
        if (
            route &&
            route.installation.installation.accountId === instanceId &&
            route.installation.installation.providerId === providerId
        ) {
            return route;
        }
    }
    return null;
}

import type { createProviderGateway } from "../../../../../gateway/createProviderGateway";
const agentId = "ulvia/agents";
export function isAgentContractId(value: unknown): value is typeof agentId {
    return value === agentId;
}
/** Only the installed agent Source can drive background execution. */
export async function selectedAgentRoute(
    gateway: Awaited<ReturnType<typeof createProviderGateway>>,
    instanceId: string,
    providerId: string,
) {
    const route = await gateway.routes.resolve(gateway.siteId, agentId);
    return route &&
        route.installation.installation.accountId === instanceId &&
        route.installation.installation.providerId === providerId
        ? route
        : null;
}

import type { ExecutionGateway } from "../../access/sources";
const agentId = "ulvia/agents";
export function isAgentContractId(value: unknown): value is typeof agentId {
    return value === agentId;
}
/** Only the installed agent Source can drive background execution. */
export async function selectedAgentRoute(gateway: ExecutionGateway, instanceId: string, providerId: string) {
    const route = await gateway.routes.resolve(gateway.siteId, agentId);
    return route &&
        route.source.release.sourceId === agentId &&
        route.installation.installation.accountId === instanceId &&
        route.installation.installation.authorityId === providerId
        ? route
        : null;
}

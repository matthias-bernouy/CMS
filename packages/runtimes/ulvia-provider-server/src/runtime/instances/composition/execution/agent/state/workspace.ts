import { AgentError } from "@bernouy/agents";
import type { AgentOptions, AgentRecord } from "@bernouy/agents";
import type { SandboxWorkspace } from "@bernouy/sandbox-service";
import type { ExecutionGateway } from "../../access/sources";
import { childId } from "./identity";
export function conversationWorkspaceId(record: Readonly<AgentRecord>) {
    return childId(record.owner, JSON.stringify([record.conversation.id, "workspace/v1"]));
}
export function conversationWorkspace(options: {
    gateway: ExecutionGateway;
    available: boolean;
}): NonNullable<AgentOptions["workspace"]> {
    return async (record, action, input, context) => {
        if (!options.available) {
            return { available: false, workspace: null };
        }
        const { gateway } = options;
        const route = await gateway.routes.resolve(gateway.siteId, context.invocation!.contractId);
        if (!route || route.source.release.sourceId !== "ulvia/agents" || !(await gateway.routes.isCurrent(route))) {
            throw new AgentError("CORE_UNAVAILABLE");
        }
        const result = await gateway.invoker.invoke({
            siteId: gateway.siteId,
            contractId: "ulvia/sandbox",
            capabilityId: `workspaces.${action}`,
            actor: await gateway.machine(route),
            input: {
                workspaceId: conversationWorkspaceId(record),
                ...(action !== "get" ? { expectedIncarnation: input.expectedIncarnation } : {}),
                ...(action === "delete" || action === "recover" ? { expectedRevision: input.expectedRevision } : {}),
                ...(action === "recover" ? { acknowledgeMemoryLoss: input.acknowledgeMemoryLoss } : {}),
            },
            ...(action !== "get" ? { idempotencyKey: crypto.randomUUID() } : {}),
            signal: context.signal ?? AbortSignal.timeout(60000),
        });
        if (result.kind === "declared-error" && result.errorCode === "NOT_FOUND" && action === "get") {
            return { available: true, workspace: null };
        }
        if (result.kind !== "success") {
            throw new AgentError("CORE_UNAVAILABLE", "The workspace operation requires inspection");
        }
        return { available: true, workspace: result.output as SandboxWorkspace };
    };
}

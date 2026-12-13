import { providerCredentialFingerprint } from "@bernouy/cms-gateway/access/providers";
import { AgentError } from "@bernouy/agents";
import type { AgentOptions, AgentRecord } from "@bernouy/agents";
import type { SandboxWorkspace } from "@bernouy/sandbox-service";
import type { createProviderGateway } from "../../../../../gateway/createProviderGateway";
import { childId } from "./identity";
export function conversationWorkspaceId(record: Readonly<AgentRecord>) {
    return childId(record.owner, JSON.stringify([record.conversation.id, "workspace/v1"]));
}
export function conversationWorkspace(options: {
    gateway: Awaited<ReturnType<typeof createProviderGateway>>;
    available: boolean;
    secret(reference: string): Promise<string | null | undefined>;
}): NonNullable<AgentOptions["workspace"]> {
    return async (record, action, input, context) => {
        if (!options.available) {
            return { available: false, workspace: null };
        }
        const { gateway } = options;
        const route = await gateway.routes.resolve(gateway.siteId, context.invocation!.contractId);
        const reference = route?.installation.installation.gatewayTokenRef;
        const token = reference ? await options.secret(reference) : null;
        if (!route || !token || !(await gateway.routes.isCurrent(route))) {
            throw new AgentError("CORE_UNAVAILABLE");
        }
        const result = await gateway.invoker.invoke({
            siteId: gateway.siteId,
            contractId: "ulvia/sandbox",
            capabilityId: `workspaces.${action}`,
            actor: {
                kind: "provider",
                installationId: route.selection.installationId,
                credentialFingerprint: providerCredentialFingerprint(token),
            },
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

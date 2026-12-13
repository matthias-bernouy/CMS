import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type {
    AgentOptions,
    AgentRecord,
    AgentWorkspaceInput,
    AgentWorkspaceLease,
    AgentWorkspaceStatus,
} from "../interfaces/Agents";
import { AgentError } from "./errors";
import { parseAgentRecord } from "./records";
function proven(lease: AgentWorkspaceLease, result: Omit<AgentWorkspaceStatus, "operation" | "conversationRevision">) {
    const view = result.workspace;
    if (!view) {
        return false;
    }
    if (view.state === "deleted") {
        return true;
    }
    if (lease.action === "delete") {
        return view.revision > lease.expectedRevision! && view.state !== "deleting";
    }
    if (lease.action === "suspend") {
        return view.incarnation > lease.expectedIncarnation || view.state === "suspended" || view.state === "failed";
    }
    return (
        (view.incarnation > lease.expectedIncarnation && ["active", "suspended", "failed"].includes(view.state)) ||
        (view.state === "failed" && view.revision > lease.expectedRevision!)
    );
}
/** Workspace mutation and run admission use the same conversation CAS, across coordinator processes. */
export async function agentWorkspace(
    options: AgentOptions,
    initial: AgentRecord,
    context: ProviderCapabilityInvocationContext,
    action: "get" | "suspend" | "delete" | "recover",
    input: AgentWorkspaceInput,
): Promise<AgentWorkspaceStatus> {
    if (action === "recover" && input.acknowledgeMemoryLoss !== true) {
        throw new AgentError("INVALID_INPUT");
    }
    if (!options.workspace) {
        return {
            available: false,
            workspace: null,
            operation: null,
            conversationRevision: initial.conversation.revision,
        };
    }
    if (
        action !== "get" &&
        ((initial.lease && initial.lease.kind !== "workspace") ||
            initial.conversation.runs.some((run) => run.state === "running"))
    ) {
        throw new AgentError("BUSY");
    }
    let record = initial;
    let expectedLease = initial.lease?.kind === "workspace" ? initial.lease.id : null;
    const inspect = () => options.workspace!(record, "get", input, context);
    let result = await inspect();
    if (action !== "get" && result.available && result.workspace) {
        if (
            (record.lease && record.lease.kind !== "workspace") ||
            record.conversation.runs.some((r) => r.state === "running")
        ) {
            throw new AgentError("BUSY");
        }
        if (record.lease?.kind === "workspace") {
            if (
                record.lease.action !== action ||
                record.lease.expectedIncarnation !== input.expectedIncarnation ||
                (action !== "suspend" && record.lease.expectedRevision !== input.expectedRevision)
            ) {
                throw new AgentError("BUSY");
            }
        } else {
            if (
                result.workspace.incarnation !== input.expectedIncarnation ||
                (action !== "suspend" && result.workspace.revision !== input.expectedRevision)
            ) {
                throw new AgentError("REVISION_CONFLICT");
            }
            record.lease = {
                kind: "workspace",
                action,
                id: crypto.randomUUID(),
                expiresAt: Date.now() + 370000,
                cancelRequested: false,
                ...options.executor,
                expectedIncarnation: input.expectedIncarnation!,
                expectedRevision: input.expectedRevision ?? null,
            };
            expectedLease = record.lease.id;
            const expected = record.conversation.revision++;
            record.conversation.updatedAt = new Date().toISOString();
            if (!(await options.store.replace(record, expected, "workspace"))) {
                throw new AgentError("REVISION_CONFLICT");
            }
        }
        try {
            result = await options.workspace(record, action, input, context);
        } catch (error) {
            await settle(await inspect().catch(() => result));
            throw error;
        }
    } else if (action !== "get" && record.lease) {
        throw new AgentError("BUSY");
    }
    await settle(result);
    return {
        ...result,
        conversationRevision: record.conversation.revision,
        operation:
            record.lease?.kind === "workspace"
                ? {
                      action: record.lease.action,
                      expectedIncarnation: record.lease.expectedIncarnation,
                      expectedRevision: record.lease.expectedRevision,
                  }
                : null,
    };
    async function settle(observation: Omit<AgentWorkspaceStatus, "operation" | "conversationRevision">) {
        if (!expectedLease) {
            return;
        }
        const fresh = await options.store.get(record.owner, record.conversation.id);
        if (!fresh) {
            throw new AgentError("NOT_FOUND");
        }
        record = parseAgentRecord(fresh);
        const lease = record.lease;
        if (lease?.kind !== "workspace" || lease.id !== expectedLease || !proven(lease, observation)) {
            return;
        }
        record.lease = null;
        const expected = record.conversation.revision++;
        record.conversation.updatedAt = new Date().toISOString();
        if (!(await options.store.replace(record, expected, "workspace"))) {
            throw new AgentError("REVISION_CONFLICT");
        }
    }
}

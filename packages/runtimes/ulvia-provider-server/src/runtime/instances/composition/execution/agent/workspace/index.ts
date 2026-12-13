import { recoverConversationWorkspace } from "./recovery";
import { TaskRequestNotStarted } from "@bernouy/agent-runtime";
import { SystemCapabilityRefusal } from "../state/calls";
import { conversationWorkspaceId } from "../state/workspace";
import type { AgentRecord } from "@bernouy/agents";
import type { ExecutionBridge } from "../engines/ports";
type Invoke = (
    contract: string,
    capability: string,
    input: unknown,
    cleanup?: boolean,
) => Promise<Record<string, unknown>>;
/** Host admission failed before any workspace code was submitted. Safe to retain as a refused tool receipt. */
export class WorkspaceAdmissionRefused extends TaskRequestNotStarted {}
export type WorkspaceExecutionBridge = {
    workspaceId: string;
    call: ExecutionBridge;
    signal: AbortSignal;
    uncertain(): boolean;
    authorize(): Promise<void>;
};
export function persistentAgentWorkspace(options: {
    record: Readonly<AgentRecord>;
    invoke: Invoke;
    poll: Invoke;
    bridge: ExecutionBridge;
    executions: Map<string, WorkspaceExecutionBridge>;
    event?(type: string, text: string): Promise<void>;
    claim(): Promise<void>;
    uncertain(): boolean;
    authorize(): Promise<void>;
    signal: AbortSignal;
}) {
    const id = conversationWorkspaceId(options.record);
    let workspace: Record<string, unknown> | undefined;
    const executionIds = new Set<string>();
    const notStarted = async (code: string, guidance: string) => {
        await options.authorize();
        workspace = undefined;
        return { output: JSON.stringify({ codeSubmitted: false, code, guidance }), error: null };
    };
    return {
        async execute(executionId: string, code: string) {
            try {
                if (!workspace) {
                    await options.claim();
                    try {
                        workspace = await options.invoke("ulvia/sandbox", "workspaces.get", { workspaceId: id });
                    } catch (error) {
                        if (!(error instanceof SystemCapabilityRefusal) || error.code !== "NOT_FOUND") {
                            throw error;
                        }
                        workspace = await options.invoke("ulvia/sandbox", "workspaces.create", { workspaceId: id });
                    }
                }
                // Metadata refresh detects idle hibernation between long model decisions.
                workspace = await options.invoke("ulvia/sandbox", "workspaces.get", { workspaceId: id });
                if (workspace.state === "failed") {
                    const recovered = await recoverConversationWorkspace(options, id, workspace);
                    workspace = recovered.workspace;
                    return recovered.result;
                }
                if (workspace.state === "suspended") {
                    workspace = await options.invoke("ulvia/sandbox", "workspaces.resume", {
                        workspaceId: id,
                        expectedIncarnation: workspace.incarnation,
                    });
                }
                if (["creating", "suspending", "resuming"].includes(String(workspace.state))) {
                    return notStarted(
                        "WORKSPACE_TRANSITION",
                        "Workspace lifecycle is in progress. This proposal was not submitted. Inspect current metadata and continue after the transition; do not replay previous actions.",
                    );
                }
                if (workspace.state !== "active") {
                    throw new Error("Workspace compute is not active");
                }
            } catch (error) {
                throw new WorkspaceAdmissionRefused(
                    error instanceof SystemCapabilityRefusal
                        ? `Workspace admission refused (${error.code}). Inspect the conversation workspace and instance allocation; no task code was submitted.`
                        : "The conversation workspace is unavailable. Inspect its saved state and worker allocation; no task code was submitted.",
                );
            }
            executionIds.add(executionId);
            options.executions.set(executionId, {
                workspaceId: id,
                call: options.bridge,
                signal: options.signal,
                uncertain: options.uncertain,
                authorize: options.authorize,
            });
            try {
                const sequenced = options.record.checkpoint?.version === 2;
                let position: Record<string, unknown> | null = null;
                if (sequenced) {
                    try {
                        position = await options.invoke("ulvia/sandbox", "workspaces.executions.next-sequence", {
                            workspaceId: id,
                        });
                    } catch {
                        return notStarted(
                            "SEQUENCE_UNAVAILABLE",
                            "Workspace sequence could not be read. No task code was submitted. Refresh workspace state before a new proposal.",
                        );
                    }
                }
                if (position && position.incarnation !== workspace.incarnation) {
                    return notStarted(
                        "INCARNATION_CHANGED",
                        "Workspace incarnation changed before submission; JavaScript globals may have changed. Read saved working notes and current resources before a new proposal. No code was submitted.",
                    );
                }
                try {
                    await options.invoke(
                        "ulvia/sandbox",
                        sequenced ? "workspaces.executions.start-sequenced" : "workspaces.executions.start",
                        {
                            workspaceId: id,
                            executionId,
                            expectedIncarnation: workspace.incarnation,
                            code,
                            ...(position ? { sequence: position.nextSequence } : {}),
                        },
                    );
                } catch (error) {
                    if (
                        error instanceof SystemCapabilityRefusal &&
                        ["STALE_TARGET", "RECOVERY_REQUIRED"].includes(error.code)
                    ) {
                        return notStarted(
                            error.code,
                            "Workspace changed before submission. This code was not dispatched. Inspect the next workspace observation and continue from saved files; do not replay previous actions.",
                        );
                    }
                    if (error instanceof SystemCapabilityRefusal && error.code === "QUOTA_EXCEEDED") {
                        throw new WorkspaceAdmissionRefused(
                            `Workspace execution admission refused (${error.code}); no task code was submitted. Inspect current workspace state before another proposal.`,
                        );
                    }
                    throw error;
                }
                return await options.poll("ulvia/sandbox", "workspaces.executions.get", { executionId });
            } finally {
                executionIds.delete(executionId);
                options.executions.delete(executionId);
            }
        },
        close() {
            for (const id of executionIds) {
                options.executions.delete(id);
            }
        },
    };
}

import type { DiagnosticsServices } from "../diagnostics/interfaces";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { TaskCheckpoint, TaskPorts, TaskLimits } from "@bernouy/agent-runtime";
import type { SandboxWorkspace } from "@bernouy/sandbox-service";
import type { AgentHistory, AgentHistoryPage } from "./History";
export type AgentWorkspaceInput = {
    conversationId: string;
    expectedIncarnation?: number;
    expectedRevision?: number;
    acknowledgeMemoryLoss?: boolean;
};
export type AgentWorkspaceStatus = {
    conversationRevision: number;
    available: boolean;
    workspace: SandboxWorkspace | null;
    operation: {
        action: "suspend" | "delete" | "recover";
        expectedIncarnation: number;
        expectedRevision: number | null;
    } | null;
};
export type AgentWorkspaceLease = {
    kind: "workspace";
    id: string;
    expiresAt: number;
    cancelRequested: boolean;
    hostId: string;
    epoch: string;
    action: "suspend" | "delete" | "recover";
    expectedIncarnation: number;
    expectedRevision: number | null;
};
export type AgentEvent = { at: string; type: string; text: string };
export type AgentMessage = { role: "user" | "assistant"; text: string };
export type AgentRun = {
    id: string;
    state: "running" | "succeeded" | "blocked" | "needs_input" | "paused" | "uncertain" | "failed" | "cancelled";
    steps: number;
    usage: { input: number; output: number };
    usageUncertain: boolean;
    events: AgentEvent[];
    error: string | null;
    activity?: { events: number; toolCalls: number; lastAt: string; latestType: string; progress: string | null };
};
export type AgentConversation = {
    id: string;
    revision: number;
    title: string;
    createdAt: string;
    updatedAt: string;
    messages: AgentMessage[];
    runs: AgentRun[];
};
export type AgentConversationSummary = Pick<AgentConversation, "id" | "revision" | "title" | "createdAt" | "updatedAt">;
export type AgentRecord = {
    owner: string;
    conversation: AgentConversation;
    checkpoint: TaskCheckpoint | null;
    contextJson: string | null;
    lease:
        | { kind?: never; id: string; expiresAt: number; cancelRequested: boolean; hostId: string; epoch: string }
        | AgentWorkspaceLease
        | null;
};
export interface AgentStore {
    insert(record: AgentRecord): Promise<boolean>;
    get(owner: string, id: string): Promise<AgentRecord | null>;
    head(owner: string, id: string): Promise<{ revision: number; lease: AgentRecord["lease"] } | null>;
    replace(
        record: AgentRecord,
        expectedRevision: number,
        purpose?: "admission" | "checkpoint" | "cancel" | "recovery" | "workspace" | "acknowledgement",
    ): Promise<boolean>;
    interrupted(hostId: string, epoch: string, before: number, limit: number): Promise<AgentRecord[]>;
    unsettled(after: string | null, limit: number): Promise<{ items: AgentRecord[]; nextCursor: string | null }>;
    list(
        owner: string,
        after: string | null,
        limit: number,
    ): Promise<{ items: AgentConversationSummary[]; nextCursor: string | null }>;
}
export type AgentTaskGrant = {
    contractId: string;
    capabilityId: string;
    allowedInputKeys: string[];
    inputEqualsJson: string;
};
export interface AgentAuthority {
    administrator(context: ProviderCapabilityInvocationContext): Promise<string>;
    current(contextJson: string): Promise<void>;
    retain(context: ProviderCapabilityInvocationContext, grants?: AgentTaskGrant[]): Promise<string>;
}
export type AgentOptions = {
    workspace?(
        record: Readonly<AgentRecord>,
        action: "get" | "suspend" | "delete" | "recover",
        input: AgentWorkspaceInput,
        context: ProviderCapabilityInvocationContext,
    ): Promise<Omit<AgentWorkspaceStatus, "operation" | "conversationRevision">>;
    store: AgentStore;
    authority: AgentAuthority;
    executor: { hostId: string; epoch: string };
    limits: TaskLimits;
    maximumSeconds: number;
    leaseMilliseconds?: number;
    now?(): number;
    /** Resolve a previous child job without submitting or replaying it. null means it remains ambiguous. */
    reconcile?(record: Readonly<AgentRecord>): Promise<TaskCheckpoint | null>;
    recoveryFailed?(conversationId: string, error: unknown): void;
    history?: AgentHistory;
    readArchive?(owner: string, conversationId: string, cursor?: number): Promise<ArchivedWindow>;
    getArchive?(owner: string, conversationId: string, revision: number): Promise<AgentConversation | null>;
    archiveConversation?(record: Readonly<AgentRecord>): Promise<void>;
    checkpointed?(record: Readonly<AgentRecord>): Promise<void>;
    ports(
        record: Readonly<AgentRecord>,
        signal: AbortSignal,
        event: (type: string, text: string) => Promise<void>,
        assertTask: () => Promise<void>,
    ): Promise<Omit<TaskPorts, "authorize" | "save" | "progress"> & { close(): Promise<void> }>;
    retain(): () => void;
};
type ArchivedWindow = { window: AgentConversation | null; nextCursor: number | null };
export interface AgentServices extends DiagnosticsServices {
    agents: {
        archive(
            context: ProviderCapabilityInvocationContext,
            input: { conversationId: string; cursor?: number },
        ): Promise<ArchivedWindow>;
        events(
            context: ProviderCapabilityInvocationContext,
            input: { conversationId: string; runId: string; windowRevision?: number; after?: number; limit?: number },
        ): Promise<AgentHistoryPage>;
        acknowledge(
            context: ProviderCapabilityInvocationContext,
            input: {
                conversationId: string;
                runId: string;
                expectedRevision: number;
                acknowledgeUncertainEffects: boolean;
            },
        ): Promise<{ acknowledged: true; conversationRevision: number }>;
        workspace(
            context: ProviderCapabilityInvocationContext,
            action: "get" | "suspend" | "delete" | "recover",
            input: AgentWorkspaceInput,
        ): Promise<AgentWorkspaceStatus>;
        authorize(context: ProviderCapabilityInvocationContext): Promise<void>;
        create(
            context: ProviderCapabilityInvocationContext,
            input: { id: string; title: string },
        ): Promise<AgentConversation>;
        get(context: ProviderCapabilityInvocationContext, id: string): Promise<AgentConversation>;
        list(
            context: ProviderCapabilityInvocationContext,
            input: { cursor?: string; limit?: number },
        ): Promise<{ items: AgentConversationSummary[]; nextCursor: string | null }>;
        send(
            context: ProviderCapabilityInvocationContext,
            input: { conversationId: string; expectedRevision: number; message: string; grants?: AgentTaskGrant[] },
        ): Promise<AgentRun>;
        cancel(
            context: ProviderCapabilityInvocationContext,
            input: { conversationId: string; runId: string },
        ): Promise<{ requested: true }>;
    };
}

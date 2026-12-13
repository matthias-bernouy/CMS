import type { WorkspaceView } from "@bernouy/sandbox";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { SystemJobs } from "@bernouy/system-jobs";
export type SandboxWorkspace = WorkspaceView;
export type WorkspaceTarget = { workspaceId: string; expectedIncarnation: number };
export type WorkspaceExecutionInput = WorkspaceTarget & { executionId: string; code: string; sequence?: number };
export interface SandboxWorkspaceBackend {
    sequence?(owner: string, id: string, signal: AbortSignal): Promise<{ incarnation: number; nextSequence: number }>;
    create(owner: string, id: string, signal: AbortSignal): Promise<SandboxWorkspace>;
    get(owner: string, id: string, signal: AbortSignal): Promise<SandboxWorkspace>;
    list(
        owner: string,
        cursor: string | null,
        limit: number,
        signal: AbortSignal,
    ): Promise<{ items: SandboxWorkspace[]; nextCursor: string | null }>;
    suspend(owner: string, input: WorkspaceTarget, signal: AbortSignal): Promise<SandboxWorkspace>;
    resume(owner: string, input: WorkspaceTarget, signal: AbortSignal): Promise<SandboxWorkspace>;
    recover(
        owner: string,
        input: WorkspaceTarget & { expectedRevision: number; acknowledgeMemoryLoss: boolean },
        signal: AbortSignal,
    ): Promise<SandboxWorkspace>;
    remove(
        owner: string,
        input: WorkspaceTarget & { expectedRevision: number },
        signal: AbortSignal,
    ): Promise<SandboxWorkspace>;
    execute(
        owner: string,
        input: WorkspaceExecutionInput,
        signal: AbortSignal,
        beforeDispatch: () => Promise<void>,
    ): Promise<{ output: string; error: string | null }>;
}
export interface SandboxWorkspaceServices {
    sequence(
        context: ProviderCapabilityInvocationContext,
        id: string,
    ): Promise<{ incarnation: number; nextSequence: number }>;
    authorize(context: ProviderCapabilityInvocationContext): Promise<void>;
    create(context: ProviderCapabilityInvocationContext, input: { workspaceId: string }): Promise<SandboxWorkspace>;
    get(context: ProviderCapabilityInvocationContext, id: string): Promise<SandboxWorkspace>;
    list(
        context: ProviderCapabilityInvocationContext,
        input: { cursor?: string; limit?: number },
    ): Promise<{ items: SandboxWorkspace[]; nextCursor: string | null }>;
    suspend(context: ProviderCapabilityInvocationContext, input: WorkspaceTarget): Promise<SandboxWorkspace>;
    resume(context: ProviderCapabilityInvocationContext, input: WorkspaceTarget): Promise<SandboxWorkspace>;
    recover(
        context: ProviderCapabilityInvocationContext,
        input: WorkspaceTarget & { expectedRevision: number; acknowledgeMemoryLoss: boolean },
    ): Promise<SandboxWorkspace>;
    remove(
        context: ProviderCapabilityInvocationContext,
        input: WorkspaceTarget & { expectedRevision: number },
    ): Promise<SandboxWorkspace>;
    start(
        context: ProviderCapabilityInvocationContext,
        input: WorkspaceExecutionInput,
    ): ReturnType<SystemJobs["start"]>;
    execution(context: ProviderCapabilityInvocationContext, id: string): ReturnType<SystemJobs["get"]>;
}

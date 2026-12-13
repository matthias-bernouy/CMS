import type { SandboxWorkspace, SandboxWorkspaceBackend } from "./Workspaces";
export type WorkspaceResources = { cpus: number; hostMemoryMiB: number; guestMemoryMiB: number; diskBytes: number };
export type WorkspaceAssignment = { nodeId: string; imageDigest: string; resources: WorkspaceResources };
type WorkspaceOperation = {
    kind: "create" | "resume" | "suspend" | "remove" | "recover";
    incarnation: number;
    revision: number;
};
export type WorkspaceAllocation = WorkspaceAssignment & {
    owner: string;
    id: string;
    view: SandboxWorkspace | null;
    compute: string | null;
    operation: WorkspaceOperation | null;
};
export type WorkspacePoolState = {
    format: "workspace-pool/v1";
    revision: number;
    enabled: boolean;
    maximumWorkspaces: number;
    maximumActive: number;
    entries: WorkspaceAllocation[];
};
/** One instance-scoped CAS document. Missing allocation never creates an implicit policy. */
export interface WorkspacePoolStore {
    retired?: {
        get(id: string): Promise<WorkspaceAllocation | null>;
        put(entry: WorkspaceAllocation): Promise<void>;
    };
    read(): Promise<WorkspacePoolState | null>;
    replace(value: WorkspacePoolState, expectedRevision: number): Promise<boolean>;
}
export interface WorkspacePoolWorkers {
    sequence?(entry: WorkspaceAllocation, signal: AbortSignal): Promise<{ incarnation: number; nextSequence: number }>;
    select(signal: AbortSignal): Promise<WorkspaceAssignment>;
    create(entry: WorkspaceAllocation, signal: AbortSignal): Promise<SandboxWorkspace>;
    cancelCreate(entry: WorkspaceAllocation, signal: AbortSignal): Promise<SandboxWorkspace>;
    cancelTransition(entry: WorkspaceAllocation, signal: AbortSignal): Promise<SandboxWorkspace>;
    get(entry: WorkspaceAllocation, signal: AbortSignal): Promise<SandboxWorkspace>;
    suspend(entry: WorkspaceAllocation, signal: AbortSignal): Promise<SandboxWorkspace>;
    recover(entry: WorkspaceAllocation, signal: AbortSignal): Promise<SandboxWorkspace>;
    resume(entry: WorkspaceAllocation, signal: AbortSignal): Promise<SandboxWorkspace>;
    remove(entry: WorkspaceAllocation, signal: AbortSignal): Promise<SandboxWorkspace>;
    execute(
        entry: WorkspaceAllocation,
        ...args: Parameters<SandboxWorkspaceBackend["execute"]> extends [string, ...infer R] ? R : never
    ): Promise<{ output: string; error: string | null }>;
}
export interface WorkspacePoolAccounting {
    holdPersistent(entry: WorkspaceAllocation): Promise<void>;
    holdCompute(entry: WorkspaceAllocation): Promise<void>;
    releaseCompute(entry: WorkspaceAllocation): Promise<void>;
    releasePersistent(entry: WorkspaceAllocation): Promise<void>;
}
export type WorkspacePoolOptions = {
    store: WorkspacePoolStore;
    workers: WorkspacePoolWorkers;
    accounting: WorkspacePoolAccounting;
};

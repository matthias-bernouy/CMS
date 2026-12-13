import type { SealedSnapshotFile } from "./SnapshotFile";
export type WorkspaceIdentity = Readonly<{ owner: string; id: string }>;
export type WorkspaceSnapshot = {
    id: string;
    generation: number;
    bytes: number;
    files: SealedSnapshotFile[];
};
export type WorkspaceExecution = {
    sequence?: number;
    id: string;
    digest: string;
    state: "running" | "completed" | "uncertain" | "refused";
    output: string | null;
    error: string | null;
};
export type WorkspaceRecord = WorkspaceIdentity & {
    imageDigest: string;
    revision: number;
    incarnation: number;
    state: "creating" | "active" | "suspending" | "suspended" | "resuming" | "failed" | "deleting" | "deleted";
    createdAt: number;
    lastActivityAt: number;
    /** Zero keeps saved data until explicit deletion. */
    expiresAt: number;
    snapshot: WorkspaceSnapshot | null;
    failure: string | null;
    executions: WorkspaceExecution[];
} & ({ format: "workspace/v1" } | { format: "workspace/v2"; lastSequence: number });
export type WorkspaceView = Omit<WorkspaceRecord, "owner" | "snapshot" | "executions" | "format" | "lastSequence"> & {
    savedGeneration: number;
    snapshotBytes: number;
};
export interface WorkspaceStore {
    retired?(identity: WorkspaceIdentity): Promise<WorkspaceRecord | null>;
    load(): Promise<WorkspaceRecord[]>;
    save(record: WorkspaceRecord): Promise<void>;
}
export type WorkspaceBridge = (method: string, args: unknown[]) => Promise<unknown>;
export interface WorkspaceDriver {
    readonly imageDigest: string;
    open(record: WorkspaceRecord, signal: AbortSignal): Promise<void>;
    recover(record: WorkspaceRecord, signal: AbortSignal): Promise<void>;
    execute(
        record: WorkspaceRecord,
        executionId: string,
        code: string,
        bridge: WorkspaceBridge,
        signal: AbortSignal,
    ): Promise<string>;
    suspend(record: WorkspaceRecord, signal: AbortSignal): Promise<WorkspaceSnapshot>;
    stop(record: WorkspaceRecord): Promise<void>;
    remove(record: WorkspaceRecord): Promise<void>;
}
export type WorkspaceLimits = Readonly<{
    maximumWorkspaces: number;
    maximumActive: number;
    maximumPerOwner: number;
    maximumActivePerOwner: number;
    maximumExecutions: number;
    maximumOutputBytes: number;
    idleMilliseconds: number;
    /** Zero disables automatic retention expiry. */
    retentionMilliseconds: number;
}>;
export type WorkspaceOptions = {
    store: WorkspaceStore;
    driver: WorkspaceDriver;
    limits: WorkspaceLimits;
    now(): number;
    assertHeld(): void;
};

/** The runtime owns egress policy; guest code can never select host endpoints. */
export interface WorkspaceNetwork {
    open(controlDirectory: string, identity: WorkspaceIdentity): Promise<{ close(): Promise<void> }>;
}

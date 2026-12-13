export type SandboxProfile = Readonly<{
    imageDigest: string;
    guestMemoryMiB: number;
    hostMemoryBytes: number;
    virtualCpus: number;
    processLimit: number;
    diskBytes: number;
    outputBytes: number;
}>;
export type SandboxIncarnation = Readonly<{ environmentId: string; epoch: number }>;
/** The host supplies verified leases/ownership; generated code never chooses a backend or host path. */
export interface SandboxBackend {
    ready(): Promise<{ ready: boolean; reasons: readonly string[] }>;
    boot(incarnation: SandboxIncarnation, profile: SandboxProfile, signal: AbortSignal): Promise<void>;
    execute(
        incarnation: SandboxIncarnation,
        executionId: string,
        code: string,
        signal: AbortSignal,
    ): Promise<{ output: string; uncertain: boolean }>;
    snapshot(
        incarnation: SandboxIncarnation,
        snapshotId: string,
        signal: AbortSignal,
    ): Promise<{ reference: string; bytes: number }>;
    restore(incarnation: SandboxIncarnation, reference: string, signal: AbortSignal): Promise<void>;
    stop(incarnation: SandboxIncarnation, signal: AbortSignal): Promise<{ terminated: true }>;
}

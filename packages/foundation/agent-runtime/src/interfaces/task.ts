export type TaskOutcome = "completed" | "blocked" | "needs_input";
export type TaskDecision = (
    | { kind: "execute"; code: string; text: string }
    | { kind: "finish"; outcome: TaskOutcome; text: string }
) & { memory?: string };
export type TokenUsage = { input: number; output: number };
export type TaskObservation = { executionId: string; code: string; output: string } | { review: string };
export type TaskCheckpoint = {
    revision: number;
    status: "running" | "paused" | "uncertain" | TaskOutcome;
    steps: number;
    usage: TokenUsage;
    usageUncertain: boolean;
    pending: { kind: "model" | "execution" | "review"; id: string } | null;
    observations: TaskObservation[];
    result?: { outcome: TaskOutcome; text: string };
} & ({ version: 1 } | { version: 2; memory: string; nextDecision: TaskDecision | null });
export type TaskLimits = {
    maxSteps: number | null;
    maxTokens: number | null;
    maxContextChars: number;
    maxCodeChars: number;
    maxOutputChars: number;
    maxResponseChars: number;
};
export type TaskPorts = {
    /** Yield only at a persisted boundary; never interrupt an in-flight operation for a host handoff. */
    shouldYield?(): boolean;
    authorize(signal: AbortSignal): Promise<void>;
    decide(
        checkpoint: Readonly<TaskCheckpoint>,
        signal: AbortSignal,
    ): Promise<{ decision: TaskDecision; usage: TokenUsage }>;
    review(
        checkpoint: Readonly<TaskCheckpoint>,
        decision: Extract<TaskDecision, { kind: "finish" }>,
        signal: AbortSignal,
    ): Promise<{ accepted: boolean; reason: string; usage: TokenUsage }>;
    execute(executionId: string, code: string, signal: AbortSignal): Promise<{ output: string; uncertain: boolean }>;
    save(checkpoint: Readonly<TaskCheckpoint>, expectedRevision: number): Promise<void>;
    /** Trusted host projection only. Archive original evidence before returning; preserve observation order/identities. */
    compact?(
        observations: readonly TaskObservation[],
        maximumChars: number,
        signal: AbortSignal,
    ): Promise<TaskObservation[]>;
    progress(text: string): Promise<void>;
};

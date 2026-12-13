import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
export type JobState = "queued" | "running" | "succeeded" | "failed" | "uncertain" | "cancelled";
export type Job = {
    id: string;
    owner: string;
    kind: string;
    revision: number;
    state: JobState;
    createdAt: string;
    updatedAt: string;
    deadlineAt: string;
    inputDigest: string;
    inputJson: string;
    contextJson: string;
    outputJson: string | null;
    error: { code: string; message: string } | null;
};
export type JobSummary = Omit<Job, "inputJson" | "contextJson" | "inputDigest" | "owner">;
export interface JobStore {
    insert(job: Job): Promise<boolean>;
    get(owner: string, id: string): Promise<Job | null>;
    next(kind: string): Promise<Job | null>;
    replace(job: Job, expectedRevision: number): Promise<boolean>;
    interrupted(kind: string, before: string, limit: number): Promise<readonly Job[]>;
}
export interface JobAuthority {
    owner(context: ProviderCapabilityInvocationContext): Promise<string>;
    current(context: ProviderCapabilityInvocationContext): Promise<void>;
}
export type JobOptions = {
    kind: string;
    store: JobStore;
    authority: JobAuthority;
    maximumSeconds: number;
    execute(job: Readonly<Job>, signal: AbortSignal, beforeDispatch: () => Promise<void>): Promise<unknown>;
    admit?(job: Readonly<Job>): Promise<void>;
    settled?(job: Readonly<Job>, dispatched: boolean): Promise<void>;
    /** Keep host dependencies alive only while a queued job is being processed. */
    retain?(): () => void;
    /** Operator diagnostics only; never include job input/output in the public record. */
    failure?(job: Pick<Job, "id" | "kind">, error: unknown, dispatched: boolean): void;
    /** Trusted adapter diagnostic code; dispatched failures still retain an uncertain outcome. Never return private text. */
    failureCode?(error: unknown, dispatched: boolean): string | undefined;
    now(): number;
};

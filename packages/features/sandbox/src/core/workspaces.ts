import { SystemJobs } from "@bernouy/system-jobs";
import type { JobOptions } from "@bernouy/system-jobs";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { SandboxAuthority } from "../interfaces/Sandbox";
import type {
    SandboxWorkspaceBackend,
    SandboxWorkspaceServices,
    WorkspaceTarget,
    WorkspaceExecutionInput,
} from "../interfaces/Workspaces";
export class SandboxWorkspaceError extends Error {
    constructor(
        readonly code:
            | "FORBIDDEN"
            | "NOT_FOUND"
            | "STALE_TARGET"
            | "INVALID_INPUT"
            | "CORE_UNAVAILABLE"
            | "BUSY"
            | "QUOTA_EXCEEDED"
            | "RECOVERY_REQUIRED"
            | "RESULT_EXPIRED",
        message: string = code,
    ) {
        super(message);
    }
}
export class SandboxWorkspaces implements SandboxWorkspaceServices {
    readonly jobs: SystemJobs;
    constructor(
        private readonly authority: SandboxAuthority,
        private readonly backend: SandboxWorkspaceBackend | null,
        jobs: Omit<JobOptions, "execute" | "authority" | "kind">,
    ) {
        this.jobs = new SystemJobs({
            ...jobs,
            kind: "sandbox.workspace-executions",
            authority,
            execute: async (job, signal, beforeDispatch) => {
                const context = JSON.parse(job.contextJson),
                    input = JSON.parse(job.inputJson);
                await this.authority.current(context);
                return this.required().execute(job.owner, input, signal, beforeDispatch);
            },
        });
    }
    private required() {
        if (!this.backend) {
            throw new SandboxWorkspaceError("CORE_UNAVAILABLE", "No admitted workspace worker pool is configured");
        }
        return this.backend;
    }
    private signal(context: ProviderCapabilityInvocationContext) {
        return context.signal ?? AbortSignal.timeout(60000);
    }
    async authorize(context: ProviderCapabilityInvocationContext) {
        await this.authority.owner(context);
    }
    async create(context: ProviderCapabilityInvocationContext, input: { workspaceId: string }) {
        const owner = await this.authority.owner(context);
        await this.authority.current(context);
        return this.required().create(owner, input.workspaceId, this.signal(context));
    }
    async get(context: ProviderCapabilityInvocationContext, id: string) {
        const owner = await this.authority.owner(context);
        const value = await this.required().get(owner, id, this.signal(context));
        await this.authority.current(context);
        return value;
    }
    async sequence(context: ProviderCapabilityInvocationContext, id: string) {
        const owner = await this.authority.owner(context),
            backend = this.required();
        if (!backend.sequence) {
            throw new SandboxWorkspaceError("CORE_UNAVAILABLE");
        }
        const result = await backend.sequence(owner, id, this.signal(context));
        await this.authority.current(context);
        return result;
    }
    async list(context: ProviderCapabilityInvocationContext, input: { cursor?: string; limit?: number }) {
        const owner = await this.authority.owner(context);
        const value = await this.required().list(owner, input.cursor ?? null, input.limit ?? 20, this.signal(context));
        await this.authority.current(context);
        return value;
    }
    async suspend(context: ProviderCapabilityInvocationContext, input: WorkspaceTarget) {
        const owner = await this.authority.owner(context);
        await this.authority.current(context);
        return this.required().suspend(owner, input, this.signal(context));
    }
    async resume(context: ProviderCapabilityInvocationContext, input: WorkspaceTarget) {
        const owner = await this.authority.owner(context);
        await this.authority.current(context);
        return this.required().resume(owner, input, this.signal(context));
    }
    async remove(context: ProviderCapabilityInvocationContext, input: WorkspaceTarget & { expectedRevision: number }) {
        const owner = await this.authority.owner(context);
        await this.authority.current(context);
        return this.required().remove(owner, input, this.signal(context));
    }
    async recover(
        context: ProviderCapabilityInvocationContext,
        input: WorkspaceTarget & { expectedRevision: number; acknowledgeMemoryLoss: boolean },
    ) {
        const owner = await this.authority.owner(context);
        await this.authority.current(context);
        return this.required().recover(owner, input, this.signal(context));
    }
    async start(context: ProviderCapabilityInvocationContext, input: WorkspaceExecutionInput) {
        const current = await this.get(context, input.workspaceId);
        if (current.incarnation !== input.expectedIncarnation || current.state !== "active") {
            throw new SandboxWorkspaceError("STALE_TARGET");
        }
        return this.jobs.start(context, input, input.executionId);
    }
    execution(context: ProviderCapabilityInvocationContext, id: string) {
        return this.jobs.get(context, id);
    }
}

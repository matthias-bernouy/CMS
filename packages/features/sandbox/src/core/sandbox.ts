import { SystemJobs } from "@bernouy/system-jobs";
import type { JobOptions } from "@bernouy/system-jobs";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type {
    SandboxServices,
    SandboxAuthority,
    SandboxEnvironments,
    SandboxExecutionBackend,
    Environment,
} from "../interfaces/Sandbox";
export class SandboxError extends Error {
    constructor(
        readonly code: "FORBIDDEN" | "NOT_FOUND" | "STALE_TARGET" | "INVALID_INPUT" | "CORE_UNAVAILABLE",
        message = code,
    ) {
        super(message);
    }
}
type Api = SandboxServices["sandbox"];
export class Sandboxes implements Api {
    readonly jobs: SystemJobs;
    constructor(
        private readonly authority: SandboxAuthority,
        private readonly store: SandboxEnvironments,
        private readonly backend: SandboxExecutionBackend,
        jobs: Omit<JobOptions, "execute" | "authority" | "kind">,
    ) {
        this.jobs = new SystemJobs({
            ...jobs,
            kind: "sandbox.executions",
            authority,
            execute: async (job, signal, beforeDispatch) => {
                const input = JSON.parse(job.inputJson);
                const context = JSON.parse(job.contextJson);
                const environment = await this.get(context, input.environmentId);
                if (environment.epoch !== input.expectedEpoch || environment.state !== "active") {
                    throw new SandboxError("STALE_TARGET");
                }
                return backend.execute(job.owner, environment, job.id, input.code, signal, beforeDispatch);
            },
        });
    }
    async authorize(context: ProviderCapabilityInvocationContext): Promise<void> {
        await this.authority.owner(context);
    }
    async get(context: ProviderCapabilityInvocationContext, id: string) {
        const owner = await this.authority.owner(context);
        const environment = await this.store.get(owner, id);
        await this.authority.current(context);
        if (!environment) {
            throw new SandboxError("NOT_FOUND");
        }
        return environment;
    }
    async create(
        context: ProviderCapabilityInvocationContext,
        input: { environmentId: string; profileRef: string },
    ): Promise<Environment> {
        const owner = await this.authority.owner(context);
        const previous = await this.store.get(owner, input.environmentId);
        await this.authority.current(context);
        if (previous) {
            if (previous.profileRef !== input.profileRef) {
                throw new SandboxError("STALE_TARGET");
            }
            return previous;
        }
        if (input.profileRef !== "javascript") {
            throw new SandboxError("INVALID_INPUT");
        }
        const now = new Date().toISOString();
        const value: Environment = {
            id: input.environmentId,
            profileRef: input.profileRef,
            epoch: 1,
            state: "suspended",
            createdAt: now,
            updatedAt: now,
        };
        await this.authority.current(context);
        if (!(await this.store.insert(owner, value))) {
            return this.get(context, input.environmentId);
        }
        try {
            await this.backend.create(owner, value, context.signal ?? AbortSignal.timeout(10000));
            await this.authority.current(context);
            value.state = "active";
            value.updatedAt = new Date().toISOString();
            if (!(await this.store.replace(owner, value, value.epoch))) {
                throw new SandboxError("STALE_TARGET");
            }
        } catch (error) {
            try {
                await this.backend.close(owner, value, AbortSignal.timeout(10000));
            } finally {
                value.state = "failed";
                value.updatedAt = new Date().toISOString();
                await this.store.replace(owner, value, value.epoch);
            }
            throw error;
        }
        return value;
    }
    async start(
        context: ProviderCapabilityInvocationContext,
        input: { executionId: string; environmentId: string; expectedEpoch: number; code: string },
    ) {
        const environment = await this.get(context, input.environmentId);
        if (environment.epoch !== input.expectedEpoch || environment.state !== "active") {
            throw new SandboxError("STALE_TARGET");
        }
        return this.jobs.start(context, input, input.executionId);
    }
    execution(context: ProviderCapabilityInvocationContext, id: string) {
        return this.jobs.get(context, id);
    }
    async remove(
        context: ProviderCapabilityInvocationContext,
        input: { environmentId: string; expectedEpoch: number },
    ): Promise<{ deleted: true }> {
        const environment = await this.get(context, input.environmentId);
        if (environment.epoch !== input.expectedEpoch) {
            throw new SandboxError("STALE_TARGET");
        }
        if (environment.state === "deleted") {
            return { deleted: true };
        }
        const owner = await this.authority.owner(context);
        await this.backend.close(owner, environment, context.signal ?? AbortSignal.timeout(10000));
        environment.state = "deleted";
        environment.epoch++;
        environment.updatedAt = new Date().toISOString();
        if (!(await this.store.replace(owner, environment, input.expectedEpoch))) {
            throw new SandboxError("STALE_TARGET");
        }
        return { deleted: true };
    }
}

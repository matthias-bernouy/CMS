import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { SystemJobs } from "@bernouy/system-jobs";
import type { SandboxWorkspaceServices } from "./Workspaces";
export type Environment = {
    id: string;
    epoch: number;
    profileRef: string;
    state: "active" | "suspended" | "failed" | "deleted";
    createdAt: string;
    updatedAt: string;
};
export interface SandboxEnvironments {
    get(owner: string, id: string): Promise<Environment | null>;
    insert(owner: string, value: Environment): Promise<boolean>;
    replace(owner: string, value: Environment, epoch: number): Promise<boolean>;
}
export interface SandboxExecutionBackend {
    create(owner: string, environment: Environment, signal: AbortSignal): Promise<void>;
    execute(
        owner: string,
        environment: Environment,
        executionId: string,
        code: string,
        signal: AbortSignal,
        beforeDispatch: () => Promise<void>,
    ): Promise<{ logs: string[] }>;
    close(owner: string, environment: Environment, signal: AbortSignal): Promise<void>;
}
export type SandboxAuthority = {
    owner(context: ProviderCapabilityInvocationContext): Promise<string>;
    current(context: ProviderCapabilityInvocationContext): Promise<void>;
};
export interface SandboxServices {
    workspaces: SandboxWorkspaceServices;
    sandbox: {
        authorize(context: ProviderCapabilityInvocationContext): Promise<void>;
        create(
            context: ProviderCapabilityInvocationContext,
            input: { environmentId: string; profileRef: string },
        ): Promise<Environment>;
        get(context: ProviderCapabilityInvocationContext, id: string): Promise<Environment>;
        remove(
            context: ProviderCapabilityInvocationContext,
            input: { environmentId: string; expectedEpoch: number },
        ): Promise<{ deleted: true }>;
        start(
            context: ProviderCapabilityInvocationContext,
            input: { executionId: string; environmentId: string; expectedEpoch: number; code: string },
        ): ReturnType<SystemJobs["start"]>;
        execution(context: ProviderCapabilityInvocationContext, id: string): ReturnType<SystemJobs["get"]>;
    };
}

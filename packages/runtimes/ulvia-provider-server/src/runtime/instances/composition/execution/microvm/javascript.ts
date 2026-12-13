import { GuestExecutionError, launchMicrovm } from "@bernouy/sandbox/firecracker";
import type { SandboxExecutionBackend, Environment } from "@bernouy/sandbox-service";
import type { ExecutionProfile } from "../profile";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
type Entry = {
    vm: Awaited<ReturnType<typeof launchMicrovm>>;
    directory: string;
    control: string;
    busy: boolean;
    stopping: boolean;
};
export class MicrovmJavascript implements SandboxExecutionBackend {
    private readonly entries = new Map<string, Entry>();
    private readonly confirmedStopped = new Set<string>();
    private pending = 0;
    private stopped = false;
    private readonly starting = new Set<string>();
    private readonly uncertain = new Set<string>();
    private readonly creating = new Set<Promise<void>>();
    constructor(
        private readonly profile: ExecutionProfile["javascript"] & { hostId: string },
        private readonly bridge: (
            owner: string,
            environment: Environment,
            executionId: string,
            method: string,
            args: unknown[],
            signal: AbortSignal,
        ) => Promise<unknown>,
    ) {}
    private key(owner: string, environment: Environment) {
        return createHash("sha256")
            .update(JSON.stringify([owner, environment.id, environment.epoch]))
            .digest("hex");
    }
    create(owner: string, environment: Environment, signal: AbortSignal): Promise<void> {
        if (this.stopped) {
            return Promise.reject(new Error("Sandbox host stopped"));
        }
        const task = this.boot(owner, environment, signal);
        this.creating.add(task);
        void task.finally(() => this.creating.delete(task)).catch(() => {});
        return task;
    }
    private async boot(owner: string, environment: Environment, signal: AbortSignal) {
        signal.throwIfAborted();
        const key = this.key(owner, environment);
        if (this.entries.has(key)) {
            return;
        }
        if (this.entries.size + this.pending >= this.profile.maximumMachines) {
            throw new Error("Sandbox compute ceiling reached");
        }
        if (this.starting.has(key)) {
            throw new Error("Sandbox is already starting");
        }
        this.confirmedStopped.delete(key);
        this.starting.add(key);
        this.uncertain.add(key);
        this.pending++;
        let vm: Entry["vm"] | undefined;
        try {
            await mkdir(this.profile.directory, { recursive: true, mode: 0o700 });
            const directory = await mkdtemp(join(this.profile.directory, "javascript-"));
            const control = await mkdtemp(join(tmpdir(), "ulvia-js-"));
            const snapshots = join(directory, "snapshots"),
                workspace = join(directory, "workspace.ext4");
            await mkdir(snapshots, { mode: 0o700 });
            await copyFile(this.profile.workspaceTemplate, workspace);
            vm = await launchMicrovm({
                ...this.profile,
                workspace,
                snapshots,
                control,
                log: join(directory, "vm.log"),
            });
            this.entries.set(key, { vm, directory, control, busy: false, stopping: false });
            signal.throwIfAborted();
            if (this.stopped) {
                throw new Error("Sandbox host stopped");
            }
            this.uncertain.delete(key);
        } catch (error) {
            if (vm) {
                await this.retire(key, this.entries.get(key)!);
                this.uncertain.delete(key);
            }
            throw error;
        } finally {
            this.pending--;
            this.starting.delete(key);
        }
    }
    async execute(
        owner: string,
        environment: Environment,
        executionId: string,
        code: string,
        signal: AbortSignal,
        beforeDispatch: () => Promise<void>,
    ) {
        const entry = this.entries.get(this.key(owner, environment));
        if (!entry || entry.busy || entry.stopping) {
            throw new Error("Sandbox unavailable or busy");
        }
        signal.throwIfAborted();
        entry.busy = true;
        const stop = () => {
            void this.close(owner, environment, AbortSignal.timeout(10000)).catch(() => {});
        };
        signal.addEventListener("abort", stop, { once: true });
        if (signal.aborted) {
            stop();
        }
        try {
            await beforeDispatch();
            signal.throwIfAborted();
            const output = await entry.vm.execute(code, (method, args) => {
                signal.throwIfAborted();
                return this.bridge(owner, environment, executionId, method, args, signal);
            });
            signal.throwIfAborted();
            return { logs: [output] };
        } catch (error) {
            if (error instanceof GuestExecutionError) {
                return { logs: [error.output, `JavaScript error: ${error.message}`] };
            }
            throw error;
        } finally {
            entry.busy = false;
            signal.removeEventListener("abort", stop);
        }
    }
    private async retire(key: string, entry: Entry) {
        entry.stopping = true;
        await entry.vm.close();
        await rm(entry.control, { recursive: true, force: true });
        await rm(entry.directory, { recursive: true, force: true });
        this.entries.delete(key);
        this.confirmedStopped.add(key);
        if (this.confirmedStopped.size > 1024) {
            this.confirmedStopped.delete(this.confirmedStopped.values().next().value!);
        }
    }
    async close(owner: string, environment: Environment, _signal: AbortSignal) {
        const key = this.key(owner, environment),
            entry = this.entries.get(key);
        if (!entry) {
            if (!this.confirmedStopped.has(key)) {
                throw new Error("Sandbox stop remains unconfirmed");
            }
            return;
        }
        await this.retire(key, entry);
    }
    async stop() {
        this.stopped = true;
        await Promise.allSettled([...this.creating]);
        for (const [key, entry] of this.entries) {
            await this.retire(key, entry);
        }
        if (this.uncertain.size) {
            throw new Error("Sandbox compute termination requires reconciliation");
        }
    }
}

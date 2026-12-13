import { launchMicrovm, restoreMicrovm, snapshotMicrovm } from "../../firecracker/launch";
import type { MicrovmOptions } from "../../firecracker/launch";
import { GuestExecutionError } from "../../firecracker/process";
import type { KekProvider } from "@bernouy/envelope-crypto";
import type { WorkspaceDriver, WorkspaceRecord, WorkspaceBridge, WorkspaceNetwork } from "../../interfaces/Workspace";
import { WorkspaceGuestFault } from "../state";
import { workspaceKey } from "../records";
import { WorkspaceArchive } from "./archive";
import { mkdir, mkdtemp, rm, lstat } from "node:fs/promises";
import { copyWorkspaceDisk } from "./sparse";
import { join } from "node:path";
import { tmpdir } from "node:os";
export type WorkspaceMachineProfile = Omit<MicrovmOptions, "workspace" | "snapshots" | "control" | "log"> & {
    directory: string;
    workspaceTemplate: string;
    diskBytes: number;
    imageDigest: string;
    keys: KekProvider;
    network?: WorkspaceNetwork;
};
type NetworkLease = Awaited<ReturnType<WorkspaceNetwork["open"]>>;
type Active = {
    vm: Awaited<ReturnType<typeof launchMicrovm>>;
    options: MicrovmOptions;
    directory: string;
    network?: NetworkLease;
};
/** All input paths are operator-owned profile data; consumer identities become hashed directory names. */
export class MicrovmWorkspaceDriver implements WorkspaceDriver {
    readonly imageDigest: string;
    private readonly active = new Map<string, Active>();
    private readonly pendingNetworks = new Map<string, { lease: NetworkLease; control: string }>();
    private readonly archive: WorkspaceArchive;
    constructor(private readonly profile: WorkspaceMachineProfile) {
        this.imageDigest = profile.imageDigest;
        this.archive = new WorkspaceArchive(profile.keys, profile.guestMemoryMiB * 1024 ** 2, profile.diskBytes);
    }
    private directory(record: WorkspaceRecord) {
        if (record.imageDigest !== this.imageDigest) {
            throw new Error("Workspace image is incompatible with this worker");
        }
        return join(this.profile.directory, workspaceKey(record));
    }
    open(record: WorkspaceRecord, signal: AbortSignal) {
        return this.boot(record, signal, false);
    }
    async recover(record: WorkspaceRecord, signal: AbortSignal) {
        await this.stop(record);
        const directory = this.directory(record),
            disk = join(directory, "workspace.ext4");
        const existing = await lstat(disk).catch(() => null);
        if (existing && (!existing.isFile() || existing.isSymbolicLink() || existing.size !== this.profile.diskBytes)) {
            throw new Error("Interrupted workspace disk is invalid");
        }
        if (!existing) {
            await this.archive.restoreDisk(directory, record, signal);
        }
        await rm(join(directory, "plain"), { recursive: true, force: true });
        await rm(join(directory, "capture"), { recursive: true, force: true });
        // The latest disk is secured and the old VMM is stopped. Retire only uncommitted save staging.
        await this.archive.retire(directory, record.snapshot?.id ?? null);
        return this.boot(record, signal, true);
    }
    private async boot(record: WorkspaceRecord, signal: AbortSignal, cold: boolean) {
        signal.throwIfAborted();
        const key = workspaceKey(record),
            directory = this.directory(record);
        if (this.active.has(key)) {
            throw new Error("Workspace already has an active VMM");
        }
        await mkdir(directory, { mode: 0o700, recursive: true });
        const info = await lstat(directory);
        if (
            !info.isDirectory() ||
            info.isSymbolicLink() ||
            (info.mode & 0o077) !== 0 ||
            info.uid !== process.getuid!()
        ) {
            throw new Error("Workspace data requires private owned storage");
        }
        const workspace = join(directory, "workspace.ext4"),
            plain = join(directory, "plain");
        const control = await mkdtemp(join(tmpdir(), "ulvia-workspace-"));
        const options: MicrovmOptions = {
            ...this.profile,
            workspace,
            snapshots: plain,
            snapshotOutput: join(directory, "capture"),
            control,
            log: join(directory, "vm.log"),
        };
        let vm: Active["vm"] | undefined;
        let network: NetworkLease | undefined;
        try {
            await mkdir(options.snapshotOutput!, { mode: 0o700 });
            const template = await lstat(this.profile.workspaceTemplate);
            if (!template.isFile() || template.isSymbolicLink() || template.size !== this.profile.diskBytes) {
                throw new Error("Workspace template does not match its reserved disk capacity");
            }
            network = await this.profile.network?.open(control, record);
            if (network) {
                this.pendingNetworks.set(key, { lease: network, control });
            }
            if (record.snapshot && !cold) {
                // Refuse existing plaintext rather than overwrite potentially newer interrupted work.
                if ((await lstat(workspace).catch(() => null)) || (await lstat(plain).catch(() => null))) {
                    throw new Error("Existing active disk requires explicit recovery");
                }
                await this.archive.restore(directory, record, signal);
                await copyWorkspaceDisk(join(plain, "disk.snapshot.ext4"), workspace, this.profile.diskBytes, signal);
                vm = await restoreMicrovm(options);
                await rm(join(plain, "disk.snapshot.ext4"));
            } else {
                await mkdir(plain, { mode: 0o700 });
                if (!cold) {
                    await copyWorkspaceDisk(this.profile.workspaceTemplate, workspace, this.profile.diskBytes, signal);
                }
                vm = await launchMicrovm(options);
            }
            this.active.set(key, { vm, options, directory, network });
            this.pendingNetworks.delete(key);
            signal.throwIfAborted();
        } catch (error) {
            const stopped = await Promise.allSettled([vm?.close(), network?.close()]);
            const failed = stopped.filter((value) => value.status === "rejected");
            if (failed.length) {
                if (vm) {
                    this.active.set(key, { vm, options, directory, network });
                    this.pendingNetworks.delete(key);
                }
                throw new AggregateError(
                    [error, ...failed.map((value) => value.reason)],
                    "Workspace startup cleanup failed",
                );
            }
            this.active.delete(key);
            this.pendingNetworks.delete(key);
            await rm(control, { recursive: true, force: true });
            throw error;
        }
    }
    async execute(
        record: WorkspaceRecord,
        _executionId: string,
        code: string,
        bridge: WorkspaceBridge,
        signal: AbortSignal,
    ) {
        const entry = this.active.get(workspaceKey(record));
        if (!entry) {
            throw new Error("Workspace VMM is unavailable");
        }
        const abort = () => {
            void Promise.allSettled([entry.vm.close(), entry.network?.close()]);
        };
        signal.addEventListener("abort", abort, { once: true });
        try {
            signal.throwIfAborted();
            return await entry.vm.execute(code, bridge);
        } catch (error) {
            if (error instanceof GuestExecutionError) {
                throw new WorkspaceGuestFault(error.message, error.output);
            }
            throw error;
        } finally {
            signal.removeEventListener("abort", abort);
        }
    }
    async suspend(record: WorkspaceRecord, signal: AbortSignal) {
        signal.throwIfAborted();
        const entry = this.active.get(workspaceKey(record));
        if (!entry) {
            throw new Error("Workspace VMM is unavailable");
        }
        const abort = () => {
            void Promise.allSettled([entry.vm.close(), entry.network?.close()]);
        };
        signal.addEventListener("abort", abort, { once: true });
        try {
            signal.throwIfAborted();
            // Ask the guest to flush ordinary writes; VMM pause/drain is the coherence boundary.
            await entry.vm.execute(
                "const p=Bun.spawn(['/bin/sync'],{stdout:'pipe',stderr:'pipe'});if(await p.exited)throw new Error('Workspace flush failed');",
            );
            signal.throwIfAborted();
            await rm(join(entry.options.snapshotOutput!, "state.snapshot"), { force: true });
            await rm(join(entry.options.snapshotOutput!, "memory.snapshot"), { force: true });
            await snapshotMicrovm(entry.vm, entry.options, false);
            return await this.archive.seal(entry.directory, record, signal);
        } finally {
            signal.removeEventListener("abort", abort);
        }
    }
    async stop(record: WorkspaceRecord) {
        const key = workspaceKey(record),
            entry = this.active.get(key);
        const pending = this.pendingNetworks.get(key);
        if (pending) {
            await pending.lease.close();
            await rm(pending.control, { recursive: true, force: true });
            this.pendingNetworks.delete(key);
        }
        if (entry) {
            const stopped = await Promise.allSettled([entry.vm.close(), entry.network?.close()]);
            const failed = stopped.filter((value) => value.status === "rejected");
            if (failed.length) {
                throw new AggregateError(
                    failed.map((value) => value.reason),
                    "Workspace network or VM stop remains unconfirmed",
                );
            }
            await rm(entry.options.control, { recursive: true, force: true });
            this.active.delete(key);
        }
        if (record.state === "suspending" && record.snapshot) {
            const directory = this.directory(record);
            await rm(join(directory, "workspace.ext4"), { force: true });
            await rm(join(directory, "plain"), { recursive: true, force: true });
            await rm(join(directory, "capture"), { recursive: true, force: true });
            await this.archive.retire(directory, record.snapshot.id);
        }
    }
    async remove(record: WorkspaceRecord) {
        if (this.active.has(workspaceKey(record))) {
            throw new Error("Stop workspace compute before deleting storage");
        }
        await rm(this.directory(record), { recursive: true, force: true });
    }
}

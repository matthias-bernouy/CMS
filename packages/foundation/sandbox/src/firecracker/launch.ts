import { jailerLauncher } from "./jailer";
import { spawnVmm } from "./process";
import { copyFile, open } from "node:fs/promises";
import { join } from "node:path";
export type MicrovmOptions = {
    hostId?: string;
    root: string;
    rootfs: string;
    workspace: string;
    snapshots: string;
    snapshotOutput?: string;
    control: string;
    log: string;
    launcherImage: string;
    guestMemoryMiB: number;
    hostMemoryMiB: number;
    cpus: number;
    processes: number;
    maximumFileBytes: number;
};
function validate(options: MicrovmOptions) {
    if (
        !options.launcherImage.includes("@sha256:") ||
        options.guestMemoryMiB < 128 ||
        options.hostMemoryMiB < options.guestMemoryMiB + 128 ||
        options.cpus < 1 ||
        options.cpus > 8 ||
        options.processes < 32 ||
        options.maximumFileBytes < 1024 * 1024
    ) {
        throw new Error("Invalid admitted microVM profile");
    }
}
/** Concrete Linux/KVM adapter. The runtime admits immutable assets and owns paths. */
export async function launchMicrovm(options: MicrovmOptions) {
    validate(options);
    const launcher = await jailerLauncher({ ...options, restore: false });
    const vm = await spawnVmm(options.root, options.log, options.control, launcher);
    const timer = setTimeout(() => {
        void vm.close().catch(() => {});
    }, 20000);
    try {
        await vm.api("PUT", "/machine-config", { vcpu_count: options.cpus, mem_size_mib: options.guestMemoryMiB });
        await vm.api("PUT", "/boot-source", {
            kernel_image_path: `${options.root}/vmlinux-6.1.188`,
            boot_args: "console=ttyS0 reboot=k panic=1 pci=off init=/init root=/dev/vda ro",
        });
        for (const [id, path, root, readonly] of [
            ["rootfs", options.rootfs, true, true],
            ["workspace", options.workspace, false, false],
        ] as const) {
            await vm.api("PUT", `/drives/${id}`, {
                drive_id: id,
                path_on_host: path,
                is_root_device: root,
                is_read_only: readonly,
            });
        }
        await vm.api("PUT", "/vsock", { guest_cid: 3, uds_path: vm.vsock });
        await vm.api("PUT", "/actions", { action_type: "InstanceStart" });
        await vm.waitBoot();
        await vm.connect();
        await vm.send({ type: "restore", files: [] });
        if ((await vm.next()).type !== "ready") {
            throw new Error("Guest worker did not become ready");
        }
        return vm;
    } catch (error) {
        try {
            await vm.close();
        } catch (cleanup) {
            throw new AggregateError([error, cleanup], "MicroVM startup and cleanup failed");
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

/** Restore only after the caller authenticated the exact memory/state/disk generation. */
export async function restoreMicrovm(options: MicrovmOptions) {
    validate(options);
    if (!options.snapshotOutput || options.snapshotOutput === options.snapshots) {
        throw new Error("Restore requires a distinct writable snapshot output directory");
    }
    const launcher = await jailerLauncher({ ...options, restore: true });
    const vm = await spawnVmm(options.root, options.log, options.control, launcher);
    try {
        await vm.api(
            "PUT",
            "/snapshot/load",
            {
                snapshot_path: join(options.snapshots, "state.snapshot"),
                mem_backend: { backend_type: "File", backend_path: join(options.snapshots, "memory.snapshot") },
                resume_vm: true,
            },
            180_000,
        );
        await vm.connect();
        return vm;
    } catch (error) {
        await vm.close();
        throw error;
    }
}

/** The VMM remains paused until the caller durably seals this full generation or explicitly recovers it. */
export async function snapshotMicrovm(
    vm: Awaited<ReturnType<typeof spawnVmm>>,
    options: MicrovmOptions,
    copyDisk = true,
) {
    const destination = options.snapshotOutput ?? options.snapshots;
    await vm.api("PATCH", "/vm", { state: "Paused" });
    await vm.api(
        "PUT",
        "/snapshot/create",
        {
            snapshot_type: "Full",
            snapshot_path: join(destination, "state.snapshot"),
            mem_file_path: join(destination, "memory.snapshot"),
        },
        180_000,
    );
    if (!copyDisk) {
        return;
    }
    const disk = join(destination, "disk.snapshot.ext4");
    await copyFile(options.workspace, disk);
    const descriptor = await open(disk, "r");
    try {
        await descriptor.sync();
    } finally {
        await descriptor.close();
    }
}

import { sealedProof } from "./sealed";
import { createHash } from "node:crypto";
import { prepareSeccomp } from "../../../../infra/sandbox/firecracker/seccomp";
import { jailerLauncher } from "./jailer";
import { tmpdir } from "node:os";
import { expect, test } from "bun:test";
import { copyFile, mkdir, rename, mkdtemp, rm, statfs } from "node:fs/promises";
import { join, resolve } from "node:path";
import { spawnVmm } from "./vmm";
import { hash, kernelHash } from "../../../../infra/sandbox/firecracker/assets";
const native = process.env.ULVIA_RUN_FIRECRACKER === "1" ? test : test.skip;
native(
    "jailed KVM restores JS and files, rejects old channels and foreign snapshot owners",
    async () => {
        process.umask(0o077);
        const root = resolve(import.meta.dir, "../../../../artifacts/sandbox/firecracker");
        const space = await statfs(root);
        if (space.bavail * space.bsize < 1536 * 1024 ** 2) {
            throw new Error("Snapshot proof requires 1.5 GiB free space with a retained safety margin");
        }
        const prepared = await Bun.file(join(root, "prepared.json")).json();
        const receipt = await Bun.file(join(prepared.directory, "receipt.json")).json();
        expect(await hash(join(root, "vmlinux-6.1.188"))).toBe(kernelHash);
        expect(await hash(join(prepared.directory, "rootfs.ext4"))).toBe(receipt.rootfsHash);
        const directory = join(root, `run-${crypto.randomUUID()}`);
        await mkdir(directory, { mode: 0o700 });
        const snapshots = join(directory, "snapshots");
        await mkdir(snapshots, { mode: 0o700 });
        const workspace = join(directory, "workspace.ext4");
        await copyFile(join(prepared.directory, "workspace.ext4"), workspace);
        const socketDirectory = await mkdtemp(join(tmpdir(), "ulvia-proof-vsock-"));
        const jailed = true;
        if (jailed) {
            await prepareSeccomp(root);
        }
        const sealed = sealedProof(
            directory,
            `sha256:${createHash("sha256")
                .update(JSON.stringify({ kernelHash, rootfs: receipt.rootfsHash, firecracker: "1.18.0" }))
                .digest("hex")}`,
        );
        const makeLauncher = (restore: boolean) =>
            jailerLauncher({
                root,
                rootfs: join(prepared.directory, "rootfs.ext4"),
                workspace,
                snapshots,
                control: socketDirectory,
                restore,
            });
        const resultPath = join(root, jailed ? "result-jailed.json" : "result.json");
        if (await Bun.file(resultPath).exists()) {
            await copyFile(resultPath, join(directory, "previous-result.json"));
        }
        await Bun.write(resultPath, JSON.stringify({ passed: false, state: "running", runDirectory: directory }));
        let launcher = jailed ? await makeLauncher(false) : undefined;
        let vm = await spawnVmm(root, join(directory, "first.log"), socketDirectory, launcher);
        const timer = setTimeout(() => {
            void vm.close();
        }, 60000);
        const started = performance.now();
        try {
            await vm.api("PUT", "/machine-config", { vcpu_count: 1, mem_size_mib: 256 });
            await vm.api("PUT", "/boot-source", {
                kernel_image_path: join(root, "vmlinux-6.1.188"),
                boot_args: "console=ttyS0 reboot=k panic=1 pci=off init=/init root=/dev/vda ro",
            });
            await vm.api("PUT", "/drives/rootfs", {
                drive_id: "rootfs",
                path_on_host: join(prepared.directory, "rootfs.ext4"),
                is_root_device: true,
                is_read_only: true,
            });
            await vm.api("PUT", "/drives/workspace", {
                drive_id: "workspace",
                path_on_host: workspace,
                is_root_device: false,
                is_read_only: false,
            });
            await vm.api("PUT", "/vsock", { guest_cid: 3, uds_path: vm.vsock });
            await vm.api("PUT", "/actions", { action_type: "InstanceStart" });
            await vm.waitBoot();
            await vm.connect();
            await vm.send({ type: "restore", files: [] });
            expect((await vm.next()).type).toBe("ready");
            const bootMs = performance.now() - started;
            const isolation = await vm.execute(
                "const fs=await import('node:fs/promises');globalThis.proof=42;await fs.writeFile('report.txt','retained');const file=await fs.open('report.txt');await file.sync();await file.close();console.log({hostSecret:process.env.ULVIA_PROOF_HOST_SECRET??null,repo:await fs.access('/app/packages').then(()=>true).catch(()=>false),socket:await fs.access('/var/run/docker.sock').then(()=>true).catch(()=>false)});try{await fetch('http://1.1.1.1',{signal:AbortSignal.timeout(500)});console.log('NETWORK_OPEN')}catch{console.log('NETWORK_BLOCKED')}",
            );
            expect(isolation).toContain("hostSecret: null");
            expect(isolation).toContain("repo: false");
            expect(isolation).toContain("socket: false");
            expect(isolation).toContain("NETWORK_BLOCKED");
            const snapshotStarted = performance.now();
            await vm.api("PATCH", "/vm", { state: "Paused" });
            await vm.api("PUT", "/snapshot/create", {
                snapshot_type: "Full",
                snapshot_path: join(snapshots, "state.snapshot"),
                mem_file_path: join(snapshots, "memory.snapshot"),
            });
            await copyFile(workspace, join(snapshots, "disk.snapshot.ext4"));
            await sealed.seal();
            const snapshotMs = performance.now() - snapshotStarted;
            const jailDiagnostics = launcher ? await launcher.inspect() : undefined;
            if (jailDiagnostics) {
                expect(jailDiagnostics).toMatch(/Uid:\s+1000\s+1000/);
                expect(jailDiagnostics).toMatch(/CapEff:\s+0000000000000000/);
                expect(jailDiagnostics).toMatch(/NoNewPrivs:\s+1/);
                expect(jailDiagnostics).toMatch(/Seccomp:\s+2/);
                expect(jailDiagnostics).toContain("MEMORY_LIMIT=536870912");
                expect(jailDiagnostics).toContain("PIDS_LIMIT=64");
                expect(jailDiagnostics).toContain("CPU_LIMIT=100000 100000");
            }
            const old = vm;
            await old.close();
            await expect(old.send({ type: "execute", code: "mutate()" })).rejects.toThrow("Retired");
            await sealed.clearPlaintext();
            await expect(sealed.restore("foreign-provider")).rejects.toThrow("binding mismatch");
            await sealed.restore();
            await rename(workspace, join(directory, "stopped-original.ext4"));
            await copyFile(join(snapshots, "disk.snapshot.ext4"), workspace);
            const restoreStarted = performance.now();
            launcher = jailed ? await makeLauncher(true) : undefined;
            vm = await spawnVmm(root, join(directory, "restored.log"), socketDirectory, launcher);
            await vm.api("PUT", "/snapshot/load", {
                snapshot_path: join(snapshots, "state.snapshot"),
                mem_backend: { backend_type: "File", backend_path: join(snapshots, "memory.snapshot") },
                resume_vm: true,
            });
            await vm.connect();
            const resumed = await vm.execute(
                "console.log({variable:globalThis.proof,file:await(await import('node:fs/promises')).readFile('report.txt','utf8')})",
            );
            expect(resumed).toContain("variable: 42");
            expect(resumed).toContain("retained");
            const restoreMs = performance.now() - restoreStarted;
            await vm.close();
            await sealed.clearPlaintext();
            await Bun.write(
                resultPath,
                JSON.stringify(
                    {
                        passed: true,
                        runDirectory: directory,
                        computeTerminationConfirmed: true,
                        jailed,
                        jailDiagnostics,
                        firecracker: "1.18.0",
                        kernelHash,
                        rootfsHash: receipt.rootfsHash,
                        bootMs,
                        snapshotMs,
                        restoreMs,
                        isolation,
                        resumed,
                        oldChannelRefused: true,
                        encryptedSnapshotRestored: true,
                        foreignSnapshotOwnerRefused: true,
                        networkDevices: 0,
                        purpose:
                            "Trusted-code encrypted snapshot feasibility; production key persistence, host policy and lifecycle admission remain separate gates",
                    },
                    null,
                    2,
                ),
            );
            console.log(
                "PASS: real KVM microVM, retained JS variable and disk file after compute stop/restore, retired channel refused",
            );
        } finally {
            clearTimeout(timer);
            await vm.close();
            await sealed.clearPlaintext();
            await rm(socketDirectory, { recursive: true, force: true });
        }
    },
    120000,
);

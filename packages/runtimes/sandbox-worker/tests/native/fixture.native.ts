import { workspaceOperationMilliseconds } from "../../src/runtime/budgets";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, chmod, lstat, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { WorkspaceWorkerClient, connectWorkspaceWorker } from "@bernouy/sandbox/worker";
const repository = resolve(import.meta.dir, "../../../../..");
const defaultEntry = resolve(import.meta.dir, "../../src/index.ts");
async function digest(file: string) {
    const hash = createHash("sha256");
    for await (const chunk of Bun.file(file).stream()) {
        hash.update(chunk);
    }
    return `sha256:${hash.digest("hex")}`;
}
async function command(args: string[], entry = defaultEntry) {
    const child = Bun.spawn([process.execPath, "--no-macros", "run", entry, ...args], {
        stdout: "pipe",
        stderr: "pipe",
    });
    const [stdout, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
    ]);
    if (status || stderr.length > 32768 || stdout.length > 32768) {
        throw new Error("Worker fixture command failed");
    }
    return JSON.parse(stdout);
}
export async function nativeWorkerFixture(imageReceipt?: string, entry = defaultEntry) {
    process.umask(0o077);
    const parent = join(repository, "artifacts/agent-platform/workspaces");
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const directory = await mkdtemp(join(parent, "worker-"));
    const sockets = await mkdtemp(join(tmpdir(), "ulvia-worker-"));
    const socket = join(sockets, "control.sock");
    const source = (await Bun.file(join(repository, "artifacts/agent-system/execution-profile.json")).json())
        .javascript;
    if (imageReceipt) {
        const image = await Bun.file(imageReceipt).json();
        if (image.format !== "ulvia-workstation-image/v2") {
            throw new Error("An exact immutable workstation receipt is required");
        }
        source.rootfs = image.rootfs;
        source.workspaceTemplate = image.workspaceTemplate;
        source.guestMemoryMiB = 2048;
        source.hostMemoryMiB = 3072;
    }
    const keys = join(directory, "keys.json");
    await command(["--initialize-keys", keys], entry);
    const host = await command(["--describe-host"], entry);
    const config = {
        format: "sandbox-worker/v2",
        workerId: "native-worker",
        stateDirectory: join(directory, "state"),
        keyRingFile: keys,
        machine: {
            egress: imageReceipt ? "public-https" : "disabled",
            root: source.root,
            rootfs: source.rootfs,
            workspaceTemplate: source.workspaceTemplate,
            launcherImage: source.launcherImage,
            guestMemoryMiB: source.guestMemoryMiB,
            hostMemoryMiB: source.hostMemoryMiB,
            cpus: 1,
            processes: 128,
            diskBytes: (await lstat(source.workspaceTemplate)).size,
            maximumFileBytes: (imageReceipt ? 8 : 2) * 1024 ** 3,
            cpuFingerprint: host.cpuFingerprint,
            kernelDigest: await digest(join(source.root, "vmlinux-6.1.188")),
            vmmDigest: await digest(join(source.root, "firecracker-v1.18.0-x86_64")),
            jailerDigest: await digest(join(source.root, "jailer-v1.18.0-x86_64")),
            rootfsDigest: await digest(source.rootfs),
            templateDigest: await digest(source.workspaceTemplate),
        },
        limits: {
            maximumWorkspaces: 2,
            maximumActive: 1,
            maximumPerOwner: 2,
            maximumActivePerOwner: 1,
            maximumExecutions: 128,
            maximumOutputBytes: 65536,
            idleMilliseconds: 900000,
            retentionMilliseconds: 30 * 86400000,
        },
        listen: { kind: "unix", path: socket, principal: "native-provider" },
    };
    const file = join(directory, "configuration.json");
    await Bun.write(file, JSON.stringify(config));
    await chmod(file, 0o600);
    let child: ReturnType<typeof Bun.spawn> | undefined,
        sequence = 0;
    const client = new WorkspaceWorkerClient((signal) =>
        connectWorkspaceWorker({ kind: "unix", path: socket }, signal),
    );
    const stop = async () => {
        if (!child || child.exitCode !== null) {
            return;
        }
        child.kill("SIGTERM");
        const timer = setTimeout(() => child?.kill("SIGKILL"), workspaceOperationMilliseconds + 10000);
        try {
            if (await child.exited) {
                throw new Error("Worker fixture did not stop gracefully");
            }
        } finally {
            clearTimeout(timer);
        }
    };
    return {
        directory,
        config,
        file,
        client,
        stop,
        async crash() {
            if (!child || child.exitCode !== null) {
                throw new Error("Fixture worker is not running");
            }
            child.kill("SIGKILL");
            await child.exited;
            child = undefined;
        },
        async start(readiness = client) {
            if (child && child.exitCode === null) {
                throw new Error("Fixture worker already running");
            }
            const log = join(directory, `worker-${++sequence}.log`);
            child = Bun.spawn([process.execPath, "--no-macros", "run", entry, file], {
                stdout: Bun.file(log),
                stderr: Bun.file(log + ".error"),
                env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", LANG: "C.UTF-8" },
            });
            const deadline = Date.now() + 60000;
            while (
                !(
                    await Bun.file(log)
                        .text()
                        .catch(() => "")
                ).includes("workspace.worker.ready")
            ) {
                if (Bun.file(log).size > 65536) {
                    throw new Error("Worker startup diagnostics exceed their bound");
                }
                if (child.exitCode !== null || Date.now() > deadline) {
                    throw new Error(`Worker fixture startup failed; inspect ${log}`);
                }
                await Bun.sleep(50);
            }
            const status = await readiness.status(AbortSignal.timeout(10000));
            readiness.pin({
                workerId: String(status.workerId),
                hostId: String(status.hostId),
                imageDigest: String(status.imageDigest),
            });
        },
        async cleanup() {
            await stop();
            await rm(sockets, { recursive: true, force: true });
        },
    };
}

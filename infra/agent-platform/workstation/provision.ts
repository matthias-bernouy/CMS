import { createHash } from "node:crypto";
import { mkdir, lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { WorkspaceWorkerClient, connectWorkspaceWorker } from "@bernouy/sandbox/worker";
const repository = resolve(import.meta.dir, "../../.."),
    receiptFile = Bun.argv[2],
    id = Bun.argv[3] ?? "local-workspace";
if (!receiptFile?.startsWith("/") || !/^[a-z][a-z0-9-]{0,31}$/u.test(id)) {
    throw new Error("Specify an absolute image receipt and an optional bounded worker ID");
}
process.umask(0o077);
const image = await Bun.file(receiptFile).json();
if (image.format !== "ulvia-workstation-image/v2") {
    throw new Error("Expected exact workstation image receipt");
}
const root = join(repository, "artifacts/agent-system/ws", id),
    file = join(root, "configuration.json"),
    keys = join(root, "keys.json"),
    stateDirectory = join(root, "state"),
    sockets = join(
        tmpdir(),
        `ulvia-ws-${process.getuid!()}-${createHash("sha256").update(repository).digest("hex").slice(0, 12)}`,
    ),
    socket = join(sockets, createHash("sha256").update(id).digest("hex").slice(0, 8) + ".sock");
await mkdir(sockets, { mode: 0o700, recursive: true });
const socketDirectory = await lstat(sockets);
if (
    !socketDirectory.isDirectory() ||
    socketDirectory.isSymbolicLink() ||
    socketDirectory.uid !== process.getuid!() ||
    socketDirectory.mode & 0o077 ||
    Buffer.byteLength(socket) > 103
) {
    throw new Error("Worker socket directory must be private, operator-owned and within the Unix path bound");
}
await mkdir(root, { mode: 0o700, recursive: true });
const metadata = await lstat(root);
if (
    !metadata.isDirectory() ||
    metadata.isSymbolicLink() ||
    metadata.uid !== process.getuid!() ||
    metadata.mode & 0o077
) {
    throw new Error("Worker root must be private and operator-owned");
}
const entry = join(repository, "packages/runtimes/sandbox-worker/src/index.ts");
async function command(args: string[]) {
    const child = Bun.spawn([process.execPath, "--no-macros", "run", entry, ...args], {
        stdout: "pipe",
        stderr: "pipe",
    });
    const [stdout, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
    ]);
    if (status || stdout.length > 32768 || stderr.length > 32768) {
        throw new Error("Worker provisioning command refused");
    }
    return JSON.parse(stdout);
}
async function digest(file: string) {
    const result = createHash("sha256");
    for await (const chunk of Bun.file(file).stream()) {
        result.update(chunk);
    }
    return `sha256:${result.digest("hex")}`;
}
const source = (await Bun.file(join(repository, "artifacts/agent-system/execution-profile.json")).json()).javascript;
const configuration = {
    format: "sandbox-worker/v2",
    workerId: id,
    stateDirectory,
    keyRingFile: keys,
    machine: {
        egress: "public-https",
        root: source.root,
        rootfs: image.rootfs,
        workspaceTemplate: image.workspaceTemplate,
        launcherImage: source.launcherImage,
        guestMemoryMiB: 2048,
        hostMemoryMiB: 3072,
        cpus: 2,
        processes: 512,
        diskBytes: image.diskBytes,
        maximumFileBytes: 8 * 1024 ** 3,
        cpuFingerprint: (await command(["--describe-host"])).cpuFingerprint,
        kernelDigest: await digest(join(source.root, "vmlinux-6.1.188")),
        vmmDigest: await digest(join(source.root, "firecracker-v1.18.0-x86_64")),
        jailerDigest: await digest(join(source.root, "jailer-v1.18.0-x86_64")),
        rootfsDigest: image.rootfsDigest,
        templateDigest: image.templateDigest,
    },
    limits: {
        maximumWorkspaces: 8,
        maximumActive: 1,
        maximumPerOwner: 8,
        maximumActivePerOwner: 1,
        maximumExecutions: 4096,
        maximumOutputBytes: 65536,
        idleMilliseconds: 900000,
        retentionMilliseconds: 0,
    },
    listen: { kind: "unix", path: socket, principal: "ulvia-provider-local" },
};
if (await Bun.file(file).exists()) {
    const retained = await Bun.file(file).json();
    // Operator capacity/retention policy survives reopen; image and worker identity stay pinned.
    configuration.limits = retained.limits;
    if (!(await Bun.file(keys).exists()) || JSON.stringify(retained) !== JSON.stringify(configuration)) {
        throw new Error("Existing worker identity, key or profile differs; use an explicit recovery/image transition");
    }
    await command(["--inspect", file]);
} else {
    if (!(await Bun.file(keys).exists())) {
        await command(["--initialize-keys", keys]);
    }
    await Bun.write(file, JSON.stringify(configuration));
}
const pidFile = join(root, "worker.pid");
let running = false;
if (await Bun.file(pidFile).exists()) {
    const pid = Number(await Bun.file(pidFile).text());
    if (!Number.isSafeInteger(pid) || pid <= 1) {
        throw new Error("Invalid worker process receipt");
    }
    const commandLine = await Bun.file(`/proc/${pid}/cmdline`)
        .text()
        .catch(() => null);
    if (commandLine && (!commandLine.includes(entry + "\0") || !commandLine.includes(file + "\0"))) {
        throw new Error("Worker PID now belongs to another process");
    }
    running = !!commandLine;
}
let child;
if (!running) {
    child = Bun.spawn([process.execPath, "--no-macros", "run", entry, file], {
        detached: true,
        stdin: "ignore",
        stdout: Bun.file(join(root, "worker.log")),
        stderr: Bun.file(join(root, "worker.error.log")),
        env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", LANG: "C.UTF-8" },
    });
    child.unref();
    await Bun.write(pidFile, String(child.pid));
}
const client = new WorkspaceWorkerClient((signal) => connectWorkspaceWorker({ kind: "unix", path: socket }, signal));
const deadline = Date.now() + 60000;
let status;
for (;;) {
    try {
        status = await client.status(AbortSignal.timeout(10000));
        break;
    } catch {
        if ((child?.exitCode !== null && child?.exitCode !== undefined) || Date.now() >= deadline) {
            child?.kill("SIGTERM");
            throw new Error("Worker did not become ready; inspect its private diagnostics");
        }
        await Bun.sleep(200);
    }
}
if (status.workerId !== id || status.ready !== true) {
    throw new Error("Worker status identity mismatch");
}
const nodes = {
    format: "workspace-pool-nodes/v1",
    nodes: [
        {
            id,
            hostId: status.hostId,
            imageDigest: status.imageDigest,
            resources: status.resources,
            endpoint: { kind: "unix", path: socket },
        },
    ],
};
const nodesFile = join(root, "nodes.json");
if (
    (await Bun.file(nodesFile).exists()) &&
    JSON.stringify(await Bun.file(nodesFile).json()) !== JSON.stringify(nodes)
) {
    throw new Error("Pinned pool-node receipt changed");
}
await Bun.write(nodesFile, JSON.stringify(nodes, null, 2) + "\n");
process.stdout.write(
    JSON.stringify({ ready: true, workerId: id, nodesFile, configurationFile: file, imageDigest: status.imageDigest }) +
        "\n",
);

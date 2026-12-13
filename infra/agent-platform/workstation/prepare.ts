import { createHash } from "node:crypto";
import { mkdir, mkdtemp, copyFile, open, chmod, statfs, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { prepareLibraries } from "./libraries";
import { nodeRuntime, prepareNode } from "./node";
const repository = resolve(import.meta.dir, "../../.."),
    parent = join(repository, "artifacts/agent-platform/workstation");
process.umask(0o077);
await mkdir(parent, { recursive: true, mode: 0o700 });
if ((await statfs(parent)).bavail * (await statfs(parent)).bsize < 20 * 1024 ** 3) {
    throw new Error("At least 20 GiB build and workspace headroom is required");
}
const profile = (await Bun.file(join(repository, "artifacts/agent-system/execution-profile.json")).json()).javascript;
async function command(args: string[], quiet = false) {
    const child = Bun.spawn(args, { stdout: quiet ? "ignore" : "inherit", stderr: "inherit" });
    if (await child.exited) {
        throw new Error(`Workstation build command failed: ${args[0]}`);
    }
}
async function hash(path: string) {
    const result = createHash("sha256");
    for await (const chunk of Bun.file(path).stream()) {
        result.update(chunk);
    }
    return result.digest("hex");
}
const build = await mkdtemp(join(parent, "build-"));
const libraries = await prepareLibraries(repository, join(build, "libraries"));
await prepareNode(parent, build);
for (const name of ["Dockerfile", "init.sh", "cli.mjs", "env.mjs", "cli-bridge.mjs", "browser.mjs"]) {
    await copyFile(join(import.meta.dir, name), join(build, name));
}
await copyFile(join(repository, "infra/agent-lab/isolation/worker.mjs"), join(build, "worker.mjs"));
await copyFile(join(profile.root, "vsock-relay"), join(build, "vsock-relay"));
await command([
    "cc",
    "-O2",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-static",
    join(import.meta.dir, "proxy.c"),
    "-o",
    join(build, "public-proxy"),
]);
const recipeHash = createHash("sha256").update("ulvia-workstation-image/v2").update(JSON.stringify(libraries));
recipeHash.update(JSON.stringify(nodeRuntime));
recipeHash.update(await Bun.file(join(repository, "infra/agent-platform/host-proof/ownership.py")).text());
for (const name of [
    "Dockerfile",
    "init.sh",
    "cli.mjs",
    "env.mjs",
    "cli-bridge.mjs",
    "worker.mjs",
    "vsock-relay",
    "public-proxy",
    "browser.mjs",
]) {
    recipeHash.update(await hash(join(build, name)));
}
recipeHash
    .update(await Bun.file(import.meta.path).text())
    .update(await Bun.file(join(import.meta.dir, "libraries.ts")).text());
const recipe = recipeHash.digest("hex"),
    directory = join(parent, `image-${recipe.slice(0, 20)}`),
    receiptFile = join(directory, "receipt.json");
if (await Bun.file(receiptFile).exists()) {
    const receipt = await Bun.file(receiptFile).json();
    if (
        receipt.recipe !== recipe ||
        receipt.rootfsDigest !== `sha256:${await hash(join(directory, "rootfs.ext4"))}` ||
        receipt.templateDigest !== `sha256:${await hash(join(directory, "workspace.ext4"))}`
    ) {
        throw new Error("Existing immutable workstation differs from its receipt");
    }
    process.stdout.write(JSON.stringify({ reused: true, receiptFile }) + "\n");
} else {
    await mkdir(directory, { mode: 0o700 });
    const tag = `ulvia-workstation:${recipe.slice(0, 20)}`;
    await command(["docker", "build", "--label", `io.ulvia.workstation.recipe=${recipe}`, "--tag", tag, build]);
    const inspect = Bun.spawn(["docker", "image", "inspect", tag, "--format", "{{.Id}}"], {
        stdout: "pipe",
        stderr: "inherit",
    });
    const imageId = (await new Response(inspect.stdout).text()).trim();
    if ((await inspect.exited) || !/^sha256:[a-f0-9]{64}$/u.test(imageId)) {
        throw new Error("Workstation image identity unavailable");
    }
    const tree = join(directory, "tree"),
        container = `ulvia-workstation-export-${process.pid}`;
    await mkdir(tree, { mode: 0o755 });
    await command(["docker", "create", "--name", container, "--network", "none", imageId]);
    try {
        await command(["docker", "cp", `${container}:/.`, tree]);
        await command(["docker", "export", "--output", join(directory, "source.tar"), container]);
    } finally {
        await command(["docker", "rm", container]);
    }
    await chmod(tree, 0o755);
    for (const [name, bytes] of [
        ["rootfs.ext4", 4 * 1024 ** 3],
        ["workspace.ext4", 4 * 1024 ** 3],
    ] as const) {
        const handle = await open(join(directory, name), "wx", 0o600);
        try {
            await handle.truncate(bytes);
        } finally {
            await handle.close();
        }
        await command([
            "mkfs.ext4",
            "-q",
            "-F",
            ...(name === "rootfs.ext4" ? ["-d", tree] : []),
            join(directory, name),
        ]);
    }
    await command(["python3", join(repository, "infra/agent-platform/host-proof/ownership.py"), directory]);
    await command(["debugfs", "-w", "-f", join(directory, "ownership.debugfs"), join(directory, "rootfs.ext4")], true);
    const receipt = {
        format: "ulvia-workstation-image/v2",
        recipe,
        imageId,
        rootfs: join(directory, "rootfs.ext4"),
        rootfsDigest: `sha256:${await hash(join(directory, "rootfs.ext4"))}`,
        workspaceTemplate: join(directory, "workspace.ext4"),
        templateDigest: `sha256:${await hash(join(directory, "workspace.ext4"))}`,
        diskBytes: 4 * 1024 ** 3,
        libraries,
        nodeRuntime,
        systemPackages: await Bun.file(join(tree, "opt/ulvia/system-packages.tsv")).text(),
    };
    await Bun.write(receiptFile, JSON.stringify(receipt, null, 2) + "\n");
    await rm(tree, { recursive: true });
    await rm(join(directory, "source.tar"));
    process.stdout.write(
        JSON.stringify({ reused: false, receiptFile, rootfsDigest: receipt.rootfsDigest, imageId }) + "\n",
    );
}
await rm(build, { recursive: true });

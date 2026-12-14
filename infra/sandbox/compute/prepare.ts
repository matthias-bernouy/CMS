import { mkdir, chmod, open, statfs } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { prepareAssets, bunImage, command, hash, kernelHash, releaseHash } from "../firecracker/assets";
process.umask(0o077);
const root = resolve(import.meta.dir, "../../../artifacts/sandbox/firecracker");
await mkdir(root, { recursive: true, mode: 0o700 });
const space = await statfs(root);
if (space.bavail * space.bsize < 3584 * 1024 ** 2) {
    throw new Error("At least 3.5 GiB free disk space is required for this bounded proof");
}
await prepareAssets(root);
await command([
    "cc",
    "-O2",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-static",
    resolve(import.meta.dir, "../firecracker/relay.c"),
    "-o",
    join(root, "vsock-relay"),
]);
const worker = join(import.meta.dir, "worker.mjs");
const init = join(import.meta.dir, "init.sh");
const workerBytes = await Bun.file(worker).arrayBuffer();
const initBytes = await Bun.file(init).arrayBuffer();
const recipe = createHash("sha256")
    .update(new Uint8Array(workerBytes))
    .update(new Uint8Array(initBytes))
    .update(bunImage)
    .update("rootfs-build/v3-vsock")
    .update(new Uint8Array(await Bun.file(join(root, "vsock-relay")).arrayBuffer()))
    .update(await Bun.file(import.meta.path).text())
    .update(await Bun.file(resolve(import.meta.dir, "../firecracker/ownership.py")).text())
    .digest("hex");
const directory = join(root, `guest-${recipe.slice(0, 16)}`);
await mkdir(directory, { mode: 0o700, recursive: true });
const receipt = join(directory, "receipt.json");
if (await Bun.file(receipt).exists()) {
    const existing = await Bun.file(receipt).json();
    if (existing.recipe !== recipe || existing.rootfsHash !== (await hash(join(directory, "rootfs.ext4")))) {
        throw new Error("Existing guest proof image differs from its receipt");
    }
} else {
    const tree = join(directory, "tree");
    await mkdir(tree, { mode: 0o700 });
    const name = `ulvia-proof-rootfs-${process.pid}`;
    await command(["docker", "create", "--name", name, "--network", "none", "--entrypoint", "/bin/true", bunImage]);
    try {
        await command(["docker", "cp", `${name}:/.`, tree]);
        await command(["docker", "export", "--output", join(directory, "source.tar"), name]);
    } finally {
        await command(["docker", "rm", name]);
    }
    await mkdir(join(tree, "runtime"), { recursive: true });
    await mkdir(join(tree, "workspace"), { recursive: true });
    await Bun.write(join(tree, "runtime/worker.mjs"), workerBytes);
    await Bun.write(join(tree, "init"), initBytes);
    await Bun.write(join(tree, "runtime/vsock-relay"), await Bun.file(join(root, "vsock-relay")).arrayBuffer());
    await chmod(join(tree, "runtime/vsock-relay"), 0o755);
    await chmod(join(tree, "init"), 0o755);
    await chmod(tree, 0o755);
    await chmod(join(tree, "runtime"), 0o755);
    await chmod(join(tree, "runtime/worker.mjs"), 0o644);
    if (
        !(await Bun.file(join(tree, "usr/bin/setpriv")).exists()) ||
        !(await Bun.file(join(tree, "usr/bin/prlimit")).exists())
    ) {
        throw new Error("Guest privilege/limit helpers are missing");
    }
    for (const [file, size] of [
        ["rootfs.ext4", 512 * 1024 * 1024],
        ["workspace.ext4", 64 * 1024 * 1024],
    ] as const) {
        const descriptor = await open(join(directory, file), "wx", 0o600);
        try {
            await descriptor.truncate(size);
        } finally {
            await descriptor.close();
        }
        await command([
            "mkfs.ext4",
            "-q",
            "-F",
            ...(file === "rootfs.ext4" ? ["-d", tree] : []),
            join(directory, file),
        ]);
    }
    await command(["python3", resolve(import.meta.dir, "../firecracker/ownership.py"), directory]);
    await command(["debugfs", "-w", "-f", join(directory, "ownership.debugfs"), join(directory, "rootfs.ext4")]);
    await Bun.write(
        receipt,
        JSON.stringify(
            {
                recipe,
                bunImage,
                kernelHash,
                releaseHash,
                rootfsHash: await hash(join(directory, "rootfs.ext4")),
                purpose: "Trusted-code feasibility proof only; not production isolation approval",
            },
            null,
            2,
        ),
    );
}
await Bun.write(join(root, "prepared.json"), JSON.stringify({ root, directory, recipe }));
console.log(`Prepared microVM proof image: ${directory}`);

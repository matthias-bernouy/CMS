import { mkdir, open, chmod, rm } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { createHash } from "node:crypto";
import { bunImage, command, prepareAssets } from "../host-proof/assets";
process.umask(0o077);
const root = resolve(import.meta.dir, "../../../artifacts/agent-platform/browser-image");
await mkdir(root, { recursive: true, mode: 0o700 });
const image = "mcr.microsoft.com/playwright@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579";
const proof = resolve(import.meta.dir, "../../../artifacts/agent-platform/host-proof");
await prepareAssets(proof);
for (const name of ["firecracker-v1.18.0-x86_64", "jailer-v1.18.0-x86_64", "vmlinux-6.1.188", "jailer-seccomp.json"]) {
    await command(["cp", join(proof, name), join(root, name)]);
}
const recipe = createHash("sha256")
    .update(image)
    .update(await Bun.file(import.meta.path).text());
for (const name of ["browser.mjs", "asset.mjs", "raster.mjs", "init.sh", "proxy.c", "ownership.py"]) {
    recipe.update(await Bun.file(join(import.meta.dir, name)).text());
}
recipe.update(await Bun.file(resolve(import.meta.dir, "../../agent-lab/isolation/worker.mjs")).text());
recipe.update(await Bun.file(resolve(import.meta.dir, "../host-proof/relay.c")).text());
const digest = recipe.digest("hex");
const directory = join(root, `image-${digest.slice(0, 16)}`);
await mkdir(directory, { recursive: true, mode: 0o700 });
const receipt = join(directory, "receipt.json");
if (!(await Bun.file(receipt).exists())) {
    const tree = join(directory, "tree");
    await mkdir(tree, { mode: 0o700 });
    const name = `ulvia-browser-image-${process.pid}`;
    await command(["docker", "create", "--name", name, "--network", "none", "--entrypoint", "/bin/true", image]);
    try {
        await command(["docker", "cp", `${name}:/.`, tree]);
        await command(["docker", "export", "--output", join(directory, "source.tar"), name]);
    } finally {
        await command(["docker", "rm", name]);
    }
    const bun = `ulvia-browser-bun-${process.pid}`;
    await command(["docker", "create", "--name", bun, "--network", "none", "--entrypoint", "/bin/true", bunImage]);
    try {
        await command(["docker", "cp", `${bun}:/usr/local/bin/bun`, join(tree, "usr/local/bin/bun")]);
    } finally {
        await command(["docker", "rm", bun]);
    }
    await mkdir(join(tree, "runtime"), { recursive: true });
    await mkdir(join(tree, "workspace"), { recursive: true });
    const core = dirname(
        Bun.resolveSync("playwright-core/package.json", dirname(Bun.resolveSync("playwright", import.meta.dir))),
    );
    await command(["cp", "-aL", core, join(tree, "runtime/playwright-core")]);
    const browserMetadata = await Bun.file(join(core, "browsers.json")).json();
    const revision = browserMetadata.browsers.find((b: { name: string }) => b.name === "chromium").revision;
    await command([
        "cp",
        "-aL",
        join(tree, `ms-playwright/chromium-${revision}/chrome-linux64`),
        join(tree, "runtime/chrome"),
    ]);
    await rm(join(tree, "ms-playwright"), { recursive: true, force: true });
    for (const [source, target] of [
        ["browser.mjs", "runtime/browser.mjs"],
        ["asset.mjs", "runtime/asset.mjs"],
        ["raster.mjs", "runtime/raster.mjs"],
        ["init.sh", "init"],
    ]) {
        await Bun.write(join(tree, target!), await Bun.file(join(import.meta.dir, source!)).arrayBuffer());
    }
    await Bun.write(
        join(tree, "runtime/worker.mjs"),
        await Bun.file(resolve(import.meta.dir, "../../agent-lab/isolation/worker.mjs")).arrayBuffer(),
    );
    for (const [source, target] of [
        [join(import.meta.dir, "proxy.c"), "browser-proxy"],
        [resolve(import.meta.dir, "../host-proof/relay.c"), "vsock-relay"],
    ]) {
        await command([
            "cc",
            "-O2",
            "-Wall",
            "-Wextra",
            "-Werror",
            "-static",
            source!,
            "-o",
            join(tree, "runtime", target!),
        ]);
        await chmod(join(tree, "runtime", target!), 0o755);
    }
    await chmod(join(tree, "init"), 0o755);
    await chmod(join(tree, "runtime/worker.mjs"), 0o644);
    await chmod(join(tree, "runtime/browser.mjs"), 0o644);
    await chmod(tree, 0o755);
    await chmod(join(tree, "runtime"), 0o755);
    for (const [file, size] of [
        ["rootfs.ext4", 4 * 1024 ** 3],
        ["workspace.ext4", 512 * 1024 ** 2],
    ] as const) {
        const fd = await open(join(directory, file), "wx", 0o600);
        try {
            await fd.truncate(size);
        } finally {
            await fd.close();
        }
        await command([
            "mkfs.ext4",
            "-q",
            "-F",
            ...(file === "rootfs.ext4" ? ["-d", tree] : []),
            join(directory, file),
        ]);
    }
    await command(["python3", join(import.meta.dir, "ownership.py"), directory]);
    await command(["debugfs", "-w", "-f", join(directory, "ownership.debugfs"), join(directory, "rootfs.ext4")]);
    await Bun.write(
        receipt,
        JSON.stringify({
            recipe: digest,
            image,
            bunImage,
            rootfsHash: await (async () => {
                const hash = createHash("sha256");
                for await (const chunk of Bun.file(join(directory, "rootfs.ext4")).stream()) {
                    hash.update(chunk);
                }
                return hash.digest("hex");
            })(),
        }),
    );
}
await Bun.write(join(root, "prepared.json"), JSON.stringify({ root, directory, recipe: digest }));
console.log(`Prepared isolated browser image ${directory}`);

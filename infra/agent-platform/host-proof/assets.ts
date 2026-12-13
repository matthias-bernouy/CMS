import { createHash } from "node:crypto";
import { join } from "node:path";
import { prepareSeccomp } from "./seccomp";
import { rename, rm } from "node:fs/promises";
export const kernelHash = "ac04d058115f86026dc74018f3c9593eb05a0344f5c25c88e445b2e72b937832";
export const releaseHash = "1ac8eec866dd5eea14efecf6323e22b23eea24054545338a5b34bc5bca6623cd";
export const bunImage = "oven/bun:1.4.5-debian@sha256:3dddea58e1f8f2240eca906b023fedb944f9a8352515a35309fd0c879fe00aaa";
export async function command(args: string[]): Promise<void> {
    const process = Bun.spawn(args, { stdout: "ignore", stderr: "inherit" });
    if (await process.exited) {
        throw new Error(`Proof command failed: ${args[0]}`);
    }
}
export async function hash(path: string): Promise<string> {
    const file = Bun.file(path);
    if (file.size > 768 * 1024 * 1024) {
        throw new Error("Proof artifact size exceeded");
    }
    const digest = createHash("sha256");
    for await (const chunk of file.stream()) {
        digest.update(chunk);
    }
    return digest.digest("hex");
}
async function download(root: string, name: string, url: string, digest: string, maximum: number) {
    const path = join(root, name);
    if (await Bun.file(path).exists()) {
        if ((await hash(path)) !== digest) {
            throw new Error(`Artifact hash mismatch: ${name}`);
        }
        return;
    }
    const temporary = `${path}.partial`;
    try {
        await command([
            "curl",
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--proto",
            "=https",
            "--tlsv1.2",
            "--max-time",
            "60",
            "--max-filesize",
            String(maximum),
            url,
            "--output",
            temporary,
        ]);
        if ((await hash(temporary)) !== digest) {
            throw new Error(`Downloaded artifact hash mismatch: ${name}`);
        }
        await rename(temporary, path);
    } finally {
        await rm(temporary, { force: true });
    }
}
export async function prepareAssets(root: string) {
    await prepareSeccomp(root);
    await download(
        root,
        "vmlinux-6.1.188",
        "https://s3.amazonaws.com/spec.ccfc.min/firecracker-ci/20261202-5d68cf7f7993-0/x86_64/vmlinux-6.1.188",
        kernelHash,
        64 * 1024 * 1024,
    );
    await download(
        root,
        "firecracker-v1.18.0-x86_64.tgz",
        "https://github.com/firecracker-microvm/firecracker/releases/download/v1.18.0/firecracker-v1.18.0-x86_64.tgz",
        releaseHash,
        10 * 1024 * 1024,
    );
    await command(["python3", join(import.meta.dir, "extract.py"), root]);
}

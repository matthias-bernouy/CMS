import { createHash } from "node:crypto";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import type { WorkerConfiguration } from "./configuration";
export async function workerCpuFingerprint() {
    if (process.platform !== "linux" || process.arch !== "x64") {
        throw new Error("This worker image requires Linux x86_64 with KVM");
    }
    const descriptor = await open("/proc/cpuinfo", "r");
    const buffer = Buffer.alloc(2 * 1024 ** 2);
    let bytesRead = 0;
    try {
        while (bytesRead < buffer.length) {
            const read = await descriptor.read(buffer, bytesRead, buffer.length - bytesRead, null);
            if (!read.bytesRead) {
                break;
            }
            bytesRead += read.bytesRead;
        }
    } finally {
        await descriptor.close();
    }
    if (bytesRead === buffer.length) {
        throw new Error("CPU compatibility inventory exceeds its bound");
    }
    const descriptions = new Set(
        buffer
            .subarray(0, bytesRead)
            .toString("utf8")
            .trim()
            .split(/\n\s*\n/u)
            .map((block) => {
                const values = Object.fromEntries(
                    block.split("\n").map((line) => {
                        const split = line.indexOf(":");
                        return [line.slice(0, split).trim(), line.slice(split + 1).trim()];
                    }),
                );
                const fields = ["vendor_id", "cpu family", "model", "stepping", "microcode", "flags"];
                if (fields.some((field) => !values[field])) {
                    throw new Error("Missing CPU compatibility evidence");
                }
                return JSON.stringify(fields.map((field) => values[field]!.split(/\s+/u).sort().join(" ")));
            }),
    );
    return `sha256:${createHash("sha256")
        .update(JSON.stringify([...descriptions].sort()))
        .digest("hex")}`;
}
export async function verifyWorkerAssets(config: WorkerConfiguration) {
    const m = config.machine;
    if ((await workerCpuFingerprint()) !== m.cpuFingerprint) {
        throw new Error("Worker CPU snapshot compatibility mismatch");
    }
    const files = [
        [join(m.root, "vmlinux-6.1.188"), m.kernelDigest, 64 * 1024 ** 2],
        [join(m.root, "firecracker-v1.18.0-x86_64"), m.vmmDigest, 32 * 1024 ** 2],
        [join(m.root, "jailer-v1.18.0-x86_64"), m.jailerDigest, 32 * 1024 ** 2],
        [m.rootfs, m.rootfsDigest, 8 * 1024 ** 3],
        [m.workspaceTemplate, m.templateDigest, m.diskBytes],
    ] as const;
    for (const [file, expected, maximum] of files) {
        const info = await lstat(file);
        if (
            !info.isFile() ||
            info.isSymbolicLink() ||
            info.size < 1 ||
            info.size > maximum ||
            (file === m.workspaceTemplate && info.size !== m.diskBytes)
        ) {
            throw new Error("Worker asset size/type mismatch");
        }
        const digest = createHash("sha256");
        for await (const chunk of Bun.file(file).stream()) {
            digest.update(chunk);
        }
        if (`sha256:${digest.digest("hex")}` !== expected) {
            throw new Error("Worker immutable asset digest mismatch");
        }
    }
    const kvm = await open("/dev/kvm", "r+");
    await kvm.close();
    return `sha256:${createHash("sha256")
        .update(JSON.stringify({ ...m, root: undefined, rootfs: undefined, workspaceTemplate: undefined }))
        .digest("hex")}`;
}

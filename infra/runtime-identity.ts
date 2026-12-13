import { createHash } from "node:crypto";
import { readdir, readFile, lstat } from "node:fs/promises";
import { join } from "node:path";

/** Deterministic production code-input identity. Image attestation remains the distribution receipt's responsibility. */
export async function runtimeBuildInputDigest(root: string, metadata: Uint8Array) {
    const files = ["bun.lock", "package.json", "tsconfig.base.json", "infra/images/provider/Dockerfile"];
    let visited = 0;
    async function visit(relative: string, source: boolean, depth: number): Promise<void> {
        if (++visited > 30_000 || depth > 32) {
            throw new Error("Runtime build input inventory exceeds its bound");
        }
        for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
            if (!source && ["node_modules", "dist", "tests", "docs"].includes(entry.name)) {
                continue;
            }
            const path = `${relative}/${entry.name}`;
            if (entry.isSymbolicLink()) {
                throw new Error(`Symbolic runtime build input: ${path}`);
            }
            if (entry.isDirectory()) {
                await visit(path, source || entry.name === "src", depth + 1);
            } else if (entry.isFile() && (source || entry.name === "package.json")) {
                files.push(path);
            }
        }
    }
    await visit("packages", false, 0);
    const hash = createHash("sha256").update("ulvia-runtime-build-inputs/v1\0").update(metadata);
    let bytes = metadata.byteLength;
    for (const path of files.sort()) {
        const stat = await lstat(join(root, path));
        if (
            !stat.isFile() ||
            stat.isSymbolicLink() ||
            stat.size > 16 * 1024 * 1024 ||
            bytes + stat.size > 128 * 1024 * 1024
        ) {
            throw new Error("Runtime build input is non-regular or exceeds its byte bound");
        }
        const content = await readFile(join(root, path));
        bytes += content.byteLength;
        if (content.byteLength > 16 * 1024 * 1024 || bytes > 128 * 1024 * 1024) {
            throw new Error("Runtime build input bytes exceed their bound");
        }
        hash.update(`\0${path}\0${content.byteLength}\0`).update(content);
    }
    return `sha256:${hash.digest("hex")}`;
}

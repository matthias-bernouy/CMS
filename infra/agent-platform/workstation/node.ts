import { createHash } from "node:crypto";
import { copyFile, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
// Official release and checksum: https://nodejs.org/en/blog/release/v26.14.0
export const nodeRuntime = {
    version: "26.14.0",
    sha256: "9d71dc178e15eb59247e7acfc863b1ad501d0c8feffbec81ff775d43cfb0e8f1",
    url: "https://nodejs.org/dist/v26.14.0/node-v26.14.0-linux-x64.tar.xz",
};
export async function prepareNode(parent: string, build: string) {
    const root = join(parent, "downloads"),
        file = join(root, `node-${nodeRuntime.version}.tar.xz`);
    await mkdir(root, { recursive: true, mode: 0o700 });
    if (!(await Bun.file(file).exists())) {
        const partial = file + ".partial";
        try {
            const child = Bun.spawn(
                [
                    "curl",
                    "--fail",
                    "--silent",
                    "--show-error",
                    "--proto",
                    "=https",
                    "--tlsv1.2",
                    "--max-time",
                    "60",
                    "--max-filesize",
                    String(80 * 1024 ** 2),
                    nodeRuntime.url,
                    "--output",
                    partial,
                ],
                { stdout: "ignore", stderr: "inherit" },
            );
            if (await child.exited) {
                throw new Error("Node artifact download failed");
            }
            await verify(partial);
            await rename(partial, file);
        } finally {
            await rm(partial, { force: true });
        }
    }
    await verify(file);
    await copyFile(file, join(build, "node.tar.xz"));
}
async function verify(file: string) {
    if (Bun.file(file).size > 80 * 1024 ** 2) {
        throw new Error("Node artifact exceeds its bound");
    }
    const hash = createHash("sha256");
    for await (const chunk of Bun.file(file).stream()) {
        hash.update(chunk);
    }
    if (hash.digest("hex") !== nodeRuntime.sha256) {
        throw new Error("Node artifact differs from its pinned official checksum");
    }
}

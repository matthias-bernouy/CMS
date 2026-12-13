import { z } from "@bernouy/ulvia-sdk";
import { lstat } from "node:fs/promises";
import { isAbsolute } from "node:path";
const path = z.string().max(4096).refine(isAbsolute);
const schema = z.strictObject({
    format: z.literal("workspace-pool-nodes/v1"),
    nodes: z
        .array(
            z.strictObject({
                id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u),
                hostId: z.string().min(1).max(128),
                imageDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
                resources: z.strictObject({
                    cpus: z.int().min(1).max(8),
                    guestMemoryMiB: z.int().min(128).max(8192),
                    hostMemoryMiB: z.int().min(256).max(12288),
                    diskBytes: z
                        .int()
                        .min(16 * 1024 ** 2)
                        .max(16 * 1024 ** 3),
                }),
                endpoint: z.discriminatedUnion("kind", [
                    z.strictObject({ kind: z.literal("unix"), path }),
                    z.strictObject({
                        kind: z.literal("tls"),
                        host: z.string().min(1).max(253),
                        port: z.int().min(1).max(65535),
                        serverName: z.string().min(1).max(253),
                        caFile: path,
                        certificateFile: path,
                        privateKeyFile: path,
                    }),
                ]),
            }),
        )
        .min(1)
        .max(8),
});
export async function readPrivateWorkspaceFile(file: string, maximumBytes: number) {
    const info = await lstat(file);
    if (
        !info.isFile() ||
        info.isSymbolicLink() ||
        info.uid !== process.getuid!() ||
        (info.mode & 0o077) !== 0 ||
        info.size > maximumBytes
    ) {
        throw new Error("Workspace operator material requires bounded private files");
    }
    return Bun.file(file);
}
export async function readWorkspaceNodes(file: string) {
    const config = schema.parse(await (await readPrivateWorkspaceFile(file, 65536)).json());
    if (new Set(config.nodes.map((n) => n.id)).size !== config.nodes.length) {
        throw new Error("Worker node IDs must be unique");
    }
    return config.nodes;
}
export type WorkspaceNode = Awaited<ReturnType<typeof readWorkspaceNodes>>[number];

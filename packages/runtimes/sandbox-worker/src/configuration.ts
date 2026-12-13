import { z } from "@bernouy/ulvia-sdk";
import { isAbsolute } from "node:path";
import { lstat } from "node:fs/promises";
const path = z.string().max(4096).refine(isAbsolute);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
const principal = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u);
const schema = z.strictObject({
    format: z.literal("sandbox-worker/v2"),
    workerId: principal,
    stateDirectory: path,
    keyRingFile: path,
    machine: z.strictObject({
        egress: z.enum(["disabled", "public-https"]),
        root: path,
        rootfs: path,
        workspaceTemplate: path,
        launcherImage: z.string().regex(/@sha256:[a-f0-9]{64}$/u),
        kernelDigest: digest,
        vmmDigest: digest,
        jailerDigest: digest,
        rootfsDigest: digest,
        templateDigest: digest,
        cpuFingerprint: digest,
        guestMemoryMiB: z.int().min(128).max(8192),
        hostMemoryMiB: z.int().min(256).max(12288),
        cpus: z.int().min(1).max(8),
        processes: z.int().min(32).max(2048),
        diskBytes: z
            .int()
            .min(16 * 1024 ** 2)
            .max(16 * 1024 ** 3),
        maximumFileBytes: z
            .int()
            .min(1024 ** 2)
            .max(16 * 1024 ** 3),
    }),
    limits: z.strictObject({
        maximumWorkspaces: z.int().min(1).max(64),
        maximumActive: z.int().min(1).max(8),
        maximumPerOwner: z.int().min(1).max(16),
        maximumActivePerOwner: z.int().min(1).max(8),
        maximumExecutions: z.int().min(1).max(4096),
        maximumOutputBytes: z.int().min(1024).max(65536),
        idleMilliseconds: z.int().min(60000).max(900000),
        retentionMilliseconds: z
            .int()
            .min(0)
            .max(90 * 86400000),
    }),
    listen: z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("unix"), path, principal }),
        z.strictObject({
            kind: z.literal("tls"),
            host: z.string().min(1).max(253),
            port: z.int().min(1024).max(65535),
            certificateFile: path,
            privateKeyFile: path,
            caFile: path,
            clients: z
                .array(z.strictObject({ principal, fingerprint256: z.string().regex(/^[A-Fa-f0-9]{64}$/u) }))
                .min(1)
                .max(16),
        }),
    ]),
});
export async function privateFile(file: string, maximumBytes: number) {
    const info = await lstat(file);
    if (
        !info.isFile() ||
        info.isSymbolicLink() ||
        info.uid !== process.getuid!() ||
        (info.mode & 0o077) !== 0 ||
        info.size > maximumBytes
    ) {
        throw new Error("Worker configuration and keys require bounded private owned files");
    }
    return Bun.file(file);
}
export async function readWorkerConfiguration(file: string) {
    const config = schema.parse(await (await privateFile(file, 65536)).json());
    if (
        config.machine.hostMemoryMiB < config.machine.guestMemoryMiB + 128 ||
        config.limits.maximumActive > config.limits.maximumWorkspaces ||
        config.limits.maximumPerOwner > config.limits.maximumWorkspaces
    ) {
        throw new Error("Worker allocation exceeds physical profile constraints");
    }
    if (
        config.listen.kind === "tls" &&
        new Set(config.listen.clients.map((c) => c.fingerprint256.toLowerCase())).size !== config.listen.clients.length
    ) {
        throw new Error("Duplicate worker client certificate identities");
    }
    return config;
}
export type WorkerConfiguration = Awaited<ReturnType<typeof readWorkerConfiguration>>;

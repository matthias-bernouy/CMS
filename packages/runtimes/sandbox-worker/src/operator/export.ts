import { acquireMicrovmHost } from "@bernouy/sandbox/firecracker";
import { FileWorkspaceStore, workspaceKey } from "@bernouy/sandbox/workspaces";
import { openSnapshotFile } from "@bernouy/sandbox/snapshots";
import { z } from "@bernouy/ulvia-sdk";
import { constants, copyFile, mkdir, lstat, open, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { isAbsolute, join } from "node:path";
import { readWorkerConfiguration, privateFile } from "../configuration";
import { workerKeys } from "../keys";
/** Offline disaster recovery, independent of CPU/image boot compatibility. Never overwrites or repairs a workspace. */
export async function exportWorkspaceDisk(inputFile: string) {
    const input = z
        .strictObject({
            format: z.literal("workspace-disk-export-request/v1"),
            configurationFile: z.string().refine(isAbsolute),
            workspaceKey: z.string().regex(/^[a-f0-9]{64}$/u),
            expectedRevision: z.int().min(1),
            outputDirectory: z.string().refine(isAbsolute),
            acknowledgeCrashConsistent: z.literal(true),
        })
        .parse(await (await privateFile(inputFile, 32768)).json());
    const config = await readWorkerConfiguration(input.configurationFile);
    // Refuses an active worker's OS lock. Once held, fence only this state directory's orphaned VMMs.
    const host = await acquireMicrovmHost(config.stateDirectory);
    let clear = () => {};
    let created = false,
        committed = false;
    try {
        const encryption = await workerKeys(config.keyRingFile, config.workerId);
        clear = encryption.clear;
        const rows = await new FileWorkspaceStore(
            join(config.stateDirectory, "records"),
            encryption.field,
            4096,
            true,
        ).load();
        const record = rows.find((r) => workspaceKey(r) === input.workspaceKey);
        if (!record || record.revision !== input.expectedRevision || record.state === "deleted") {
            throw new Error("Export target/revision mismatch");
        }
        await mkdir(input.outputDirectory, { mode: 0o700 });
        created = true;
        const directory = join(config.stateDirectory, "machines", input.workspaceKey),
            source = join(directory, "workspace.ext4"),
            disk = join(input.outputDirectory, "workspace.ext4");
        const active = await lstat(source).catch(() => null);
        if (active) {
            if (!active.isFile() || active.isSymbolicLink() || active.size !== config.machine.diskBytes) {
                throw new Error("Latest disk is invalid; refusing an older-generation fallback");
            }
            await copyFile(source, disk, constants.COPYFILE_EXCL);
        } else {
            const snapshot = record.snapshot,
                manifest = snapshot?.files.find((f) => f.binding.kind === "disk");
            if (!snapshot || !manifest) {
                throw new Error("No authenticated retained disk exists");
            }
            await openSnapshotFile(
                {
                    source: join(directory, "generations", snapshot.id, "disk.sealed"),
                    destination: disk,
                    binding: manifest.binding,
                    maxBytes: config.machine.diskBytes,
                    keys: encryption.keys,
                },
                manifest,
            );
        }
        const hash = createHash("sha256");
        for await (const chunk of Bun.file(disk).stream()) {
            hash.update(chunk);
        }
        const descriptor = await open(disk, "r");
        try {
            await descriptor.sync();
        } finally {
            await descriptor.close();
        }
        const receipt = {
            format: "workspace-disk-export/v1",
            workspaceKey: input.workspaceKey,
            id: record.id,
            owner: record.owner,
            revision: record.revision,
            incarnation: record.incarnation,
            imageDigest: record.imageDigest,
            source: active ? "latest-active-disk" : "authenticated-saved-generation",
            memoryExported: false,
            crashConsistent: true,
            digest: `sha256:${hash.digest("hex")}`,
            bytes: Bun.file(disk).size,
        };
        const output = await open(join(input.outputDirectory, "receipt.json"), "wx", 0o600);
        try {
            await output.writeFile(JSON.stringify(receipt, null, 2) + "\n");
            await output.sync();
        } finally {
            await output.close();
        }
        const parent = await open(input.outputDirectory, "r");
        try {
            await parent.sync();
        } finally {
            await parent.close();
        }
        committed = true;
        return receipt;
    } finally {
        if (created && !committed) {
            await rm(input.outputDirectory, { recursive: true, force: true });
        }
        clear();
        await host.release();
    }
}

import type { KekProvider } from "@bernouy/envelope-crypto";
import type { WorkspaceRecord, WorkspaceSnapshot } from "../../interfaces/Workspace";
import type { SnapshotBinding, SealedSnapshotFile } from "../../interfaces/SnapshotFile";
import { sealSnapshotFile } from "../../snapshots/seal";
import { openSnapshotFile } from "../../snapshots/open";
import { mkdir, opendir, rm, open } from "node:fs/promises";
import { join } from "node:path";
export class WorkspaceArchive {
    constructor(
        private readonly keys: KekProvider,
        private readonly memoryBytes: number,
        private readonly diskBytes: number,
    ) {}
    private files() {
        return [
            ["memory", "memory.snapshot", this.memoryBytes],
            ["state", "state.snapshot", 64 * 1024 ** 2],
            ["disk", "disk.snapshot.ext4", this.diskBytes],
        ] as const;
    }
    private binding(
        record: WorkspaceRecord,
        snapshot: WorkspaceSnapshot,
        kind: SnapshotBinding["kind"],
    ): SnapshotBinding {
        return {
            scopeId: record.owner,
            environmentId: record.id,
            snapshotId: snapshot.id,
            generation: snapshot.generation,
            imageDigest: record.imageDigest,
            kind,
        };
    }
    async seal(directory: string, record: WorkspaceRecord, signal: AbortSignal): Promise<WorkspaceSnapshot> {
        const root = join(directory, "generations");
        await mkdir(root, { mode: 0o700, recursive: true });
        let count = 0;
        const entries = await opendir(root);
        for await (const entry of entries) {
            if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/u.test(entry.name) || ++count > 1) {
                throw new Error("Snapshot staging requires reconciliation before another generation");
            }
        }
        const snapshot: WorkspaceSnapshot = {
            id: crypto.randomUUID(),
            generation: (record.snapshot?.generation ?? 0) + 1,
            bytes: 0,
            files: [],
        };
        const destination = join(root, snapshot.id);
        await mkdir(destination, { mode: 0o700 });
        let success = false;
        try {
            for (const [kind, name, maximum] of this.files()) {
                const manifest = await sealSnapshotFile({
                    source: kind === "disk" ? join(directory, "workspace.ext4") : join(directory, "capture", name),
                    destination: join(destination, `${kind}.sealed`),
                    binding: this.binding(record, snapshot, kind),
                    maxBytes: maximum,
                    keys: this.keys,
                    signal,
                });
                snapshot.files.push(manifest);
                snapshot.bytes += manifest.ciphertextBytes;
                // The paused VMM uses its original disk/memory, not this new capture file.
                // Retire each authenticated temporary before sealing the next component.
                if (kind !== "disk") {
                    await rm(join(directory, "capture", name));
                }
            }
            const parent = await open(root, "r");
            try {
                await parent.sync();
            } finally {
                await parent.close();
            }
            success = true;
            return snapshot;
        } finally {
            if (!success) {
                await rm(destination, { recursive: true, force: true });
            }
        }
    }
    async restore(directory: string, record: WorkspaceRecord, signal: AbortSignal) {
        const snapshot = record.snapshot;
        if (!snapshot) {
            throw new Error("A complete saved generation is required");
        }
        const destination = join(directory, "plain");
        await mkdir(destination, { mode: 0o700 });
        const files = this.files();
        try {
            for (let index = 0; index < files.length; index++) {
                const [kind, name, maximum] = files[index]!;
                const manifest: SealedSnapshotFile = snapshot.files[index]!;
                await openSnapshotFile(
                    {
                        source: join(directory, "generations", snapshot.id, `${kind}.sealed`),
                        destination: join(destination, name),
                        binding: this.binding(record, snapshot, kind),
                        maxBytes: maximum,
                        keys: this.keys,
                        signal,
                    },
                    manifest,
                );
            }
        } catch (error) {
            await rm(destination, { recursive: true, force: true });
            throw error;
        }
    }
    async restoreDisk(directory: string, record: WorkspaceRecord, signal: AbortSignal) {
        const snapshot = record.snapshot,
            manifest = snapshot?.files.find((file) => file.binding.kind === "disk");
        if (!snapshot || !manifest) {
            throw new Error("An authenticated retained disk is required");
        }
        await openSnapshotFile(
            {
                source: join(directory, "generations", snapshot.id, "disk.sealed"),
                destination: join(directory, "workspace.ext4"),
                binding: this.binding(record, snapshot, "disk"),
                maxBytes: this.diskBytes,
                keys: this.keys,
                signal,
            },
            manifest,
        );
    }
    async retire(directory: string, keep: string | null) {
        const root = join(directory, "generations");
        const entries = await opendir(root).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT" && keep === null) {
                return null;
            }
            throw error;
        });
        if (!entries) {
            return;
        }
        const names: string[] = [];
        for await (const entry of entries) {
            if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/u.test(entry.name) || names.length >= 2) {
                throw new Error("Invalid snapshot generation inventory");
            }
            names.push(entry.name);
        }
        if (keep !== null && !names.includes(keep)) {
            throw new Error("The committed snapshot generation is missing");
        }
        for (const name of names) {
            if (name !== keep) {
                await rm(join(root, name), { recursive: true });
            }
        }
    }
}

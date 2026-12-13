import { parseBlob, serializeBlob } from "@bernouy/envelope-crypto";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import type { WorkspaceRecord, WorkspaceStore, WorkspaceIdentity } from "../interfaces/Workspace";
import { lstat, mkdir, open, opendir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseWorkspaceRecord, workspaceKey } from "./records";
/** Runtime holds an exclusive physical-host lock throughout this store's lifetime. */
export class FileWorkspaceStore implements WorkspaceStore {
    private capacity: { sizes: Map<string, number>; bytes: number } | undefined;
    private loading: Promise<WorkspaceRecord[]> | undefined;
    private readonly writing = new Set<string>();
    constructor(
        private readonly directory: string,
        private readonly crypto: FieldCrypto,
        private readonly maximumRecords: number,
        private readonly readOnly = false,
    ) {
        if (!Number.isSafeInteger(maximumRecords) || maximumRecords < 1 || maximumRecords > 4096) {
            throw new Error("Invalid workspace inventory bound");
        }
    }
    private async ready() {
        if (!this.readOnly) {
            await mkdir(this.directory, { recursive: true, mode: 0o700 });
        }
        const info = await lstat(this.directory);
        if (
            !info.isDirectory() ||
            info.isSymbolicLink() ||
            (info.mode & 0o077) !== 0 ||
            info.uid !== process.getuid!()
        ) {
            throw new Error("Workspace records require a private owned directory");
        }
    }
    load() {
        this.loading ??= this.read().finally(() => {
            this.loading = undefined;
        });
        return this.loading;
    }
    private async read() {
        if (this.writing.size) {
            throw new Error("Drain metadata writes before reloading inventory");
        }
        this.capacity = undefined;
        await this.ready();
        const sizes = new Map<string, number>();
        const records: WorkspaceRecord[] = [];
        let totalBytes = 0,
            entries = 0;
        const directory = await opendir(this.directory);
        for await (const entry of directory) {
            if (entry.name === "retired" && entry.isDirectory()) {
                continue;
            }
            if (++entries > this.maximumRecords * 2) {
                throw new Error("Workspace inventory entry ceiling exceeded");
            }
            if (entry.isFile() && /^\.[a-f0-9]{64}-[a-f0-9-]{36}\.pending$/u.test(entry.name)) {
                if (!this.readOnly) {
                    await rm(join(this.directory, entry.name));
                }
                continue;
            }
            if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/u.test(entry.name) || records.length >= this.maximumRecords) {
                throw new Error("Workspace inventory is invalid or exceeds its bound");
            }
            const file = Bun.file(join(this.directory, entry.name));
            totalBytes += file.size;
            if (file.size > 2 * 1024 * 1024 || totalBytes > 64 * 1024 * 1024) {
                throw new Error("Workspace record byte ceiling exceeded");
            }
            const envelope = await file.json();
            if (
                !envelope ||
                Object.keys(envelope).length !== 2 ||
                envelope.format !== "workspace-record/v1" ||
                typeof envelope.payload !== "string"
            ) {
                throw new Error("Invalid encrypted workspace envelope");
            }
            const record = parseWorkspaceRecord(JSON.parse(await this.crypto.decrypt(parseBlob(envelope.payload))));
            if (`${workspaceKey(record)}.json` !== entry.name) {
                throw new Error("Workspace record owner binding mismatch");
            }
            if (record.state === "deleted" && !this.readOnly) {
                await this.archive(workspaceKey(record));
                totalBytes -= file.size;
                continue;
            }
            sizes.set(workspaceKey(record), file.size);
            records.push(record);
        }
        this.capacity = { sizes, bytes: totalBytes };
        return records;
    }
    async save(record: WorkspaceRecord) {
        if (this.readOnly) {
            throw new Error("This workspace store is inspection-only");
        }
        if (!this.capacity) {
            await this.load();
        }
        await this.ready();
        const checked = parseWorkspaceRecord(record);
        const body = JSON.stringify({
            format: "workspace-record/v1",
            payload: serializeBlob(await this.crypto.encrypt(JSON.stringify(checked))),
        });
        if (Buffer.byteLength(body) > 2 * 1024 * 1024) {
            throw new Error("Workspace record retention ceiling exceeded");
        }
        const key = workspaceKey(checked),
            bytes = Buffer.byteLength(body),
            capacity = this.capacity!;
        const previous = capacity.sizes.get(key) ?? 0;
        if (
            this.writing.has(key) ||
            (!capacity.sizes.has(key) && capacity.sizes.size >= this.maximumRecords) ||
            capacity.bytes - previous + bytes > 64 * 1024 * 1024
        ) {
            throw new Error("Workspace record inventory capacity exceeded");
        }
        // Reserve before asynchronous IO. A failed fsync keeps the conservative charge until restart.
        const reserved = Math.max(previous, bytes);
        capacity.bytes += reserved - previous;
        capacity.sizes.set(key, reserved);
        this.writing.add(key);
        try {
            await this.persist(key, body);
            capacity.bytes += bytes - reserved;
            capacity.sizes.set(key, bytes);
            if (checked.state === "deleted") {
                await this.archive(key);
                capacity.bytes -= bytes;
                capacity.sizes.delete(key);
            }
        } finally {
            this.writing.delete(key);
        }
    }
    private async archive(key: string) {
        const directory = join(this.directory, "retired");
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await this.checkRetired(directory);
        const file = key + ".json";
        await rename(join(this.directory, file), join(directory, file));
        for (const parent of [directory, this.directory]) {
            const handle = await open(parent, "r");
            try {
                await handle.sync();
            } finally {
                await handle.close();
            }
        }
    }
    private async checkRetired(path: string) {
        const info = await lstat(path);
        if (!info.isDirectory() || info.uid !== process.getuid!() || (info.mode & 0o077) !== 0) {
            throw new Error("Invalid retired workspace directory");
        }
    }
    async retired(identity: WorkspaceIdentity) {
        const key = workspaceKey(identity);
        const directory = join(this.directory, "retired");
        const path = join(directory, key + ".json");
        try {
            await this.checkRetired(directory);
            const info = await lstat(path);
            if (!info.isFile() || info.size > 2 * 1024 ** 2) {
                throw new Error("Invalid retired workspace file");
            }
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                return null;
            }
            throw error;
        }
        const data = await Bun.file(path).json();
        if (data.format !== "workspace-record/v1") {
            throw new Error("Invalid retired record format");
        }
        const record = parseWorkspaceRecord(JSON.parse(await this.crypto.decrypt(parseBlob(data.payload))));
        if (record.state !== "deleted" || workspaceKey(record) !== key) {
            throw new Error("Invalid retired workspace identity");
        }
        return record;
    }
    private async persist(key: string, body: string) {
        const temporary = join(this.directory, `.${key}-${crypto.randomUUID()}.pending`);
        const descriptor = await open(temporary, "wx", 0o600);
        try {
            await descriptor.writeFile(body);
            await descriptor.sync();
        } finally {
            await descriptor.close();
        }
        try {
            await rename(temporary, join(this.directory, `${key}.json`));
            const parent = await open(this.directory, "r");
            try {
                await parent.sync();
            } finally {
                await parent.close();
            }
        } finally {
            await rm(temporary, { force: true });
        }
    }
}

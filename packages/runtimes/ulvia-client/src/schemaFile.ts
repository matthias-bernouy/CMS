import {
    constants,
    lstatSync,
    openSync,
    fstatSync,
    readSync,
    closeSync,
    writeFileSync,
    renameSync,
    unlinkSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { CachedSchema, SchemaStore } from "@bernouy/ulvia-client";
const maximum = 256 * 1024;
type Entry = CachedSchema & { key: string };
/** Private bounded metadata only; no tokens, business results or authorization decisions. */
export class SchemaFile implements SchemaStore {
    private disabled = false;
    constructor(
        private readonly directory: string,
        private readonly scope: string,
        private readonly credential: string,
        private readonly now = Date.now,
    ) {
        this.privateDirectory();
    }
    private privateDirectory() {
        const stat = lstatSync(this.directory);
        if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0) {
            throw new Error("Schema cache requires a real private connection directory");
        }
    }
    private valid(entry: Entry): boolean {
        try {
            const identity = JSON.parse(entry.key);
            const value = entry.value;
            return (
                Array.isArray(identity) &&
                identity.length === 3 &&
                identity[0] === this.credential &&
                identity[1] === value.contractId &&
                identity[2] === value.id &&
                typeof value.contractId === "string" &&
                value.contractId.length <= 193 &&
                typeof value.id === "string" &&
                value.id.length <= 128 &&
                typeof value.definitionJson === "string" &&
                JSON.parse(value.definitionJson).id === value.id &&
                typeof value.releaseDigest === "string" &&
                typeof value.description === "string" &&
                typeof value.behavior === "object" &&
                Array.isArray(value.docs) &&
                Number.isFinite(entry.expires) &&
                entry.expires > this.now() &&
                entry.expires <= this.now() + 60000
            );
        } catch {
            return false;
        }
    }
    private entries(): Entry[] {
        if (this.disabled) {
            return [];
        }
        let handle: number | undefined;
        try {
            this.privateDirectory();
            handle = openSync(
                join(this.directory, "schemas.json"),
                constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
            );
            const stat = fstatSync(handle);
            if (!stat.isFile() || stat.size > maximum || (stat.mode & 0o077) !== 0) {
                return [];
            }
            const bytes = Buffer.alloc(maximum + 1);
            const size = readSync(handle, bytes, 0, bytes.length, 0);
            if (size > maximum) {
                return [];
            }
            const value = JSON.parse(bytes.subarray(0, size).toString("utf8"));
            if (
                value.schema !== "ulvia.schema-cache.v1" ||
                value.scope !== this.scope ||
                !Array.isArray(value.entries) ||
                value.entries.length > 32
            ) {
                return [];
            }
            return value.entries.filter((entry: Entry) => this.valid(entry));
        } catch {
            return [];
        } finally {
            if (handle !== undefined) {
                closeSync(handle);
            }
        }
    }
    read(key: string): CachedSchema | undefined {
        return this.entries().find((entry) => entry.key === key);
    }
    write(key: string, entry: CachedSchema): void {
        if (this.disabled || !this.valid({ ...entry, key })) {
            return;
        }
        if (Buffer.byteLength(JSON.stringify({ ...entry, key })) > maximum) {
            return;
        }
        this.privateDirectory();
        const entries = this.entries().filter((item) => item.key !== key);
        entries.push({ ...entry, key });
        let text = "";
        while (entries.length) {
            text = JSON.stringify({ schema: "ulvia.schema-cache.v1", scope: this.scope, entries });
            if (entries.length <= 32 && Buffer.byteLength(text) <= maximum) {
                break;
            }
            entries.shift();
        }
        if (!entries.length) {
            return;
        }
        const temporary = join(this.directory, `${randomUUID()}.schema.tmp`);
        try {
            writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
            renameSync(temporary, join(this.directory, "schemas.json"));
        } finally {
            try {
                unlinkSync(temporary);
            } catch {
                /* Renamed or never created. */
            }
        }
    }
    clear(): void {
        this.disabled = true;
        try {
            this.privateDirectory();
            unlinkSync(join(this.directory, "schemas.json"));
        } catch {
            /* An absent or inaccessible optimization is already unavailable. */
        }
    }
}

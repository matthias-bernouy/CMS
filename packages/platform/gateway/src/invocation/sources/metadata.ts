import type { SourceReference, SourceReleaseReader } from "@bernouy/ulvia-sources";
import { resolveSource, sourceMetadata } from "@bernouy/ulvia-sources";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import type { SourceMetadataEntry, SourceMetadataCacheLimits } from "./interfaces";

/** Immutable native metadata only. Mutable approvals, observations and grants never enter this cache. */
export class SourceMetadataCache {
    private readonly values = new Map<string, SourceMetadataEntry>();
    private readonly pending = new Map<string, Promise<SourceMetadataEntry>>();
    private bytes = 0;
    private pendingBytes = 0;
    private readonly reader: SourceReleaseReader;
    private readonly limits: SourceMetadataCacheLimits;
    constructor(
        reader: SourceReleaseReader,
        limits: SourceMetadataCacheLimits = {
            maxEntries: 128,
            maxBytes: 32 * 1024 * 1024,
            maxPending: 8,
        },
    ) {
        if (!reader || typeof reader.get !== "function") {
            throw new TypeError("Source metadata requires a native reader");
        }
        this.reader = Object.freeze({ get: reader.get.bind(reader) });
        if (
            !limits ||
            Object.keys(limits).sort().join(",") !== "maxBytes,maxEntries,maxPending" ||
            !Number.isSafeInteger(limits.maxEntries) ||
            limits.maxEntries < 0 ||
            limits.maxEntries > 512 ||
            !Number.isSafeInteger(limits.maxBytes) ||
            limits.maxBytes < 1 ||
            limits.maxBytes > 32 * 1024 * 1024 ||
            !Number.isSafeInteger(limits.maxPending) ||
            limits.maxPending < 1 ||
            limits.maxPending > 8
        ) {
            throw new TypeError("Invalid Source metadata cache limits");
        }
        this.limits = Object.freeze({ ...limits });
    }
    async get(value: SourceReference): Promise<SourceMetadataEntry> {
        const pin = parseSourceReference(value);
        const key = `${pin.sourceId}\0${pin.version}\0${pin.digest}`;
        const existing = this.values.get(key);
        if (existing) {
            this.values.delete(key);
            this.values.set(key, existing);
            return existing;
        }
        const running = this.pending.get(key);
        if (running) {
            return running;
        }
        if (this.pending.size >= this.limits.maxPending) {
            throw new Error("SOURCE_METADATA_BUSY");
        }
        const pending = this.load(pin).then((entry) => {
            if (this.limits.maxEntries && entry.bytes <= this.limits.maxBytes) {
                while (
                    this.values.size &&
                    (this.values.size >= this.limits.maxEntries || this.bytes + entry.bytes > this.limits.maxBytes)
                ) {
                    const oldest = this.values.keys().next().value!;
                    this.bytes -= this.values.get(oldest)!.bytes;
                    this.values.delete(oldest);
                }
                this.values.set(key, entry);
                this.bytes += entry.bytes;
            }
            return entry;
        });
        this.pending.set(key, pending);
        try {
            return await pending;
        } finally {
            if (this.pending.get(key) === pending) {
                this.pending.delete(key);
            }
        }
    }
    private async load(pin: SourceReference): Promise<SourceMetadataEntry> {
        let bytes = 0;
        const read = async (id: string, version: string) => {
            const found = await this.reader.get(id, version);
            if (!found) {
                return null;
            }
            const source = sourceMetadata(found);
            if (source.release.sourceId !== id || source.release.version !== version) {
                throw new TypeError("Source metadata coordinate mismatch");
            }
            const size = new TextEncoder().encode(source.canonicalJson).byteLength;
            if (bytes + size > 32 * 1024 * 1024 || this.pendingBytes + size > 32 * 1024 * 1024) {
                throw new TypeError("Source metadata loads exceed their shared 32 MiB bound");
            }
            bytes += size;
            this.pendingBytes += size;
            return source;
        };
        try {
            const source = await read(pin.sourceId, pin.version);
            if (!source || source.digest !== pin.digest) {
                throw new TypeError("Selected exact Source metadata is unavailable");
            }
            const resolved = await resolveSource({ get: read }, source);
            let aliases = 0;
            for (const [index] of resolved.lineage.entries()) {
                const owners = new Set(resolved.lineage.slice(index).map(({ digest }) => digest));
                aliases += resolved.capabilities.filter(({ owner }) => owners.has(owner.digest)).length;
                if (aliases > 8192) {
                    throw new TypeError("Source route aliases exceed their capability bound");
                }
            }
            return Object.freeze({ source, resolved, bytes });
        } finally {
            this.pendingBytes -= bytes;
        }
    }
}

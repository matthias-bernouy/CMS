import type { CachedSchema, SchemaStore } from "../interfaces/cache";
import { UlviaClientError } from "./http";
import { PendingDescription } from "./pending";
import type { CapabilitySummary } from "../interfaces/client";

type Limits = { entries: number; bytes: number; pending: number; ttlMs: number; now: () => number };
/** Only previously disclosed request plans are cached. Invocation authority is never cached. */
export class PreparedDescriptions {
    private readonly entries = new Map<string, { value: CapabilitySummary; bytes: number; expires: number }>();
    private readonly pending = new Map<string, PendingDescription>();
    private bytes = 0;
    private epoch = 0;
    constructor(
        private readonly limits: Limits = { entries: 32, bytes: 256 * 1024, pending: 16, ttlMs: 60000, now: Date.now },
        private readonly store?: SchemaStore,
    ) {}
    clear(): void {
        this.entries.clear();
        this.bytes = 0;
        this.epoch++;
        try {
            this.store?.clear();
        } catch {
            /* Optional metadata persistence cannot change invocation outcomes. */
        }
    }
    async get(
        key: string,
        load: (signal: AbortSignal) => Promise<CapabilitySummary>,
        signal?: AbortSignal,
    ): Promise<CapabilitySummary> {
        signal?.throwIfAborted();
        const epoch = this.epoch;
        const current = this.entries.get(key);
        if (current) {
            this.entries.delete(key);
            this.bytes -= current.bytes;
            if (current.expires > this.limits.now()) {
                this.entries.set(key, current);
                this.bytes += current.bytes;
                return current.value;
            }
        }
        const pendingKey = `${epoch}:${key}`;
        const existing = this.pending.get(pendingKey);
        if (existing) {
            if (existing.controller.signal.aborted) {
                throw new UlviaClientError("metadata_busy", 429);
            }
            return existing.wait(signal);
        }
        if (this.pending.size >= this.limits.pending) {
            throw new UlviaClientError("metadata_busy", 429);
        }
        const pending = new PendingDescription(async (sharedSignal) => {
            let cached: CachedSchema | undefined;
            try {
                cached = this.store?.read(key);
            } catch {
                /* Fall back to fresh metadata. */
            }
            const fresh = !cached || cached.expires <= this.limits.now();
            const value = fresh ? await load(sharedSignal) : cached!.value;
            const expires = fresh ? this.limits.now() + this.limits.ttlMs : cached!.expires;
            sharedSignal.throwIfAborted();
            const bytes = new TextEncoder().encode(key + JSON.stringify(value)).byteLength;
            if (this.epoch === epoch && bytes <= this.limits.bytes) {
                while (this.entries.size >= this.limits.entries || this.bytes + bytes > this.limits.bytes) {
                    const oldest = this.entries.keys().next().value;
                    if (oldest === undefined) {
                        break;
                    }
                    this.bytes -= this.entries.get(oldest)!.bytes;
                    this.entries.delete(oldest);
                }
                this.entries.set(key, { value, bytes, expires });
                if (fresh) {
                    try {
                        this.store?.write(key, { value, expires });
                    } catch {
                        /* Cache writes are best effort. */
                    }
                }
                this.bytes += bytes;
            }
            return value;
        });
        this.pending.set(pendingKey, pending);
        const settled = () => {
            this.pending.delete(pendingKey);
        };
        void pending.promise.then(settled, settled);
        return pending.wait(signal);
    }
}

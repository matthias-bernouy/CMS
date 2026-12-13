import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { WorkflowError } from "@bernouy/workflows";
import type { EventDefinition } from "@bernouy/cms-events";

/** Immutable declaration metadata only. Every caller still fences its current native route and authority. */
export class WorkflowEventMetadataCache {
    private epoch: string | undefined;
    private generation = 0;
    private bytes = 0;
    private readonly entries = new Map<string, { bytes: number; value: EventDefinition }>();
    private readonly pending = new Map<string, Promise<EventDefinition>>();
    constructor(private readonly limits = { entries: 32, bytes: 4 * 1024 * 1024, pending: 4 }) {
        if (Object.values(limits).some((n) => !Number.isSafeInteger(n) || n < 1)) {
            throw new TypeError("Invalid Workflow metadata cache bounds");
        }
        this.limits = Object.freeze({ ...limits });
    }
    async get(epoch: string, key: string, load: () => Promise<EventDefinition>): Promise<EventDefinition> {
        if (this.epoch !== epoch) {
            this.epoch = epoch;
            this.generation++;
            this.entries.clear();
            this.bytes = 0;
        }
        const generation = this.generation;
        const identity = canonicalizeIJson([epoch, key]);
        const existing = this.entries.get(identity);
        if (existing) {
            this.entries.delete(identity);
            this.entries.set(identity, existing);
            return existing.value;
        }
        const held = this.pending.get(identity);
        if (held) {
            return held;
        }
        if (this.pending.size >= this.limits.pending) {
            throw new WorkflowError("CORE_UNAVAILABLE");
        }
        const loading = Promise.resolve()
            .then(load)
            .then((value) => {
                const bytes = Buffer.byteLength(identity) + Buffer.byteLength(canonicalizeIJson(value));
                const frozen = deepFreeze(value);
                if (this.generation === generation && bytes <= this.limits.bytes) {
                    while (this.entries.size >= this.limits.entries || this.bytes + bytes > this.limits.bytes) {
                        const oldest = this.entries.keys().next().value!;
                        this.bytes -= this.entries.get(oldest)!.bytes;
                        this.entries.delete(oldest);
                    }
                    this.entries.set(identity, { bytes, value: frozen });
                    this.bytes += bytes;
                }
                return frozen;
            });
        this.pending.set(identity, loading);
        try {
            return await loading;
        } finally {
            if (this.pending.get(identity) === loading) {
                this.pending.delete(identity);
            }
        }
    }
}

import type { MetricBatch, ProcessSample } from "../schemas/metrics";
import { HISTOGRAM_BOUNDS_MS } from "../schemas/metrics";

/** One instance's unsampled HTTP completions. No paths, identities or payloads are retained. */
export class MetricCollector {
    private readonly queue: MetricBatch[] = [];
    private current: MetricBatch;
    private droppedRequests = 0;
    private sending?: Promise<void>;
    private readonly timer: ReturnType<typeof setInterval>;
    private closed = false;
    constructor(
        private readonly options: {
            send: (batch: MetricBatch) => Promise<void>;
            process: () => ProcessSample;
            now?: () => number;
            closeGraceMs?: number;
        },
    ) {
        this.current = this.empty();
        this.timer = setInterval(() => {
            void this.flush();
        }, 30000);
        this.timer.unref?.();
    }
    record(status: number, durationMs: number) {
        if (
            this.closed ||
            !Number.isInteger(status) ||
            status < 100 ||
            status > 599 ||
            !Number.isFinite(durationMs) ||
            durationMs < 0
        ) {
            return;
        }
        if (this.current.minute !== this.minute()) {
            this.seal();
        }
        if (this.current.count >= 1000000) {
            this.droppedRequests++;
            return;
        }
        const duration = Math.min(120000, durationMs);
        this.current.count++;
        this.current.clientErrors += Number(status >= 400 && status < 500);
        this.current.serverErrors += Number(status >= 500);
        this.current.durationSumMs += duration;
        const bin = HISTOGRAM_BOUNDS_MS.findIndex((bound) => duration <= bound);
        this.current.histogram[bin]!++;
    }
    async flush() {
        if (this.closed) {
            return;
        }
        const cutoff = (this.options.now?.() ?? Date.now()) - 3540000;
        while (this.queue[0] && Date.parse(this.queue[0].minute) < cutoff) {
            const expired = this.queue.shift()!;
            this.droppedRequests += expired.count + expired.droppedRequests;
        }
        if (Date.parse(this.current.minute) < cutoff) {
            this.droppedRequests += this.current.count;
            this.current = this.empty();
        }
        this.seal();
        if (!this.sending) {
            this.sending = this.drain().finally(() => {
                this.sending = undefined;
            });
        }
        await this.sending;
    }
    async close() {
        clearInterval(this.timer);
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                this.flush(),
                new Promise<void>((resolve) => {
                    timeout = setTimeout(resolve, Math.min(5000, Math.max(1, this.options.closeGraceMs ?? 5000)));
                }),
            ]);
        } finally {
            clearTimeout(timeout);
            this.closed = true;
            this.queue.length = 0;
        }
    }
    private seal() {
        this.current.process = this.options.process();
        this.current.droppedRequests = this.droppedRequests;
        this.droppedRequests = 0;
        if (this.queue.length >= 8) {
            this.droppedRequests += this.current.count + this.current.droppedRequests;
        } else {
            this.queue.push(this.current);
        }
        this.current = this.empty();
    }
    private async drain() {
        while (this.queue.length && !this.closed) {
            try {
                await this.options.send(this.queue[0]!);
                this.queue.shift();
            } catch {
                // Retry the identical batch ID and bytes; uncertain acknowledgements cannot double-count.
                return;
            }
        }
    }
    private minute() {
        return new Date(Math.floor((this.options.now?.() ?? Date.now()) / 60000) * 60000).toISOString();
    }
    private empty(): MetricBatch {
        return {
            id: crypto.randomUUID(),
            minute: this.minute(),
            count: 0,
            clientErrors: 0,
            serverErrors: 0,
            durationSumMs: 0,
            histogram: HISTOGRAM_BOUNDS_MS.map(() => 0),
            droppedRequests: 0,
            process: this.options.process(),
        };
    }
}

import type { MetricBatch, MetricsQuery, ProcessSample } from "../schemas/metrics";
import { MonitoringError, emptyBucket, validateBatch, validateQuery } from "./batches";

import type { Source } from "../interfaces/Window";
import { projectMetrics } from "./projection";

/** Host-owned, one-hour rolling telemetry. Restart loss and collection gaps are explicit. */
export class MetricsWindow {
    private readonly startedAt: string;
    private readonly sources = new Map<string, Source>();
    private readonly receipts = new Map<string, { fingerprint: string; expires: number }>();
    private readonly processes = new Map<string, ProcessSample>();
    private rejectedBatches = 0;
    private prunedAt = -Infinity;
    constructor(private readonly now: () => number = Date.now) {
        this.startedAt = new Date(now()).toISOString();
    }
    append(instanceId: string, input: MetricBatch) {
        const now = this.now();
        const batch = validateBatch(input, now);
        this.prune(now);
        const key = `${instanceId}/${batch.id}`;
        const fingerprint = JSON.stringify(batch);
        const receipt = this.receipts.get(key);
        if (receipt) {
            if (receipt.fingerprint !== fingerprint) {
                throw new MonitoringError("BATCH_CONFLICT");
            }
            return { accepted: true as const };
        }
        if (
            this.receipts.size >= 131072 ||
            (!this.sources.has(instanceId) && this.sources.size >= 256) ||
            (!this.processes.has(batch.process.nodeId) && this.processes.size >= 32)
        ) {
            this.rejectedBatches++;
            throw new MonitoringError("CAPACITY_EXCEEDED");
        }
        const source = this.sources.get(instanceId) ?? {
            lastReceivedAt: "",
            buckets: new Map(),
            droppedRequests: 0,
        };
        const time = Date.parse(batch.minute);
        const bucket = source.buckets.get(time) ?? emptyBucket();
        bucket.count += batch.count;
        bucket.clientErrors += batch.clientErrors;
        bucket.serverErrors += batch.serverErrors;
        bucket.durationSumMs += batch.durationSumMs;
        batch.histogram.forEach((value, index) => {
            bucket.histogram[index]! += value;
        });
        source.buckets.set(time, bucket);
        source.lastReceivedAt = new Date(now).toISOString();
        source.droppedRequests = Math.min(Number.MAX_SAFE_INTEGER, source.droppedRequests + batch.droppedRequests);
        this.sources.set(instanceId, source);
        this.receipts.set(key, { fingerprint, expires: now + 3600000 });
        const previous = this.processes.get(batch.process.nodeId);
        if (!previous || Date.parse(previous.sampledAt) < Date.parse(batch.process.sampledAt)) {
            this.processes.set(batch.process.nodeId, batch.process);
        }
        return { accepted: true as const };
    }
    query(input: MetricsQuery) {
        const now = this.now();
        const query = validateQuery(input, now);
        this.prune(now);
        return projectMetrics(query, this.sources, this.startedAt, this.rejectedBatches, now);
    }
    processSamples(provider: ProcessSample) {
        const now = this.now();
        this.prune(now);
        return {
            scope: "shared-processes" as const,
            samples: [
                { ...provider, service: "ulvia-provider" as const, stale: false },
                ...[...this.processes.values()].map((sample) => ({
                    ...sample,
                    service: "cms-edge" as const,
                    stale: now - Date.parse(sample.sampledAt) > 90000,
                })),
            ],
        };
    }
    private prune(now: number) {
        if (Math.floor(now / 1000) === this.prunedAt) {
            return;
        }
        this.prunedAt = Math.floor(now / 1000);
        for (const [key, receipt] of this.receipts) {
            if (receipt.expires <= now) {
                this.receipts.delete(key);
            }
        }
        for (const [id, source] of this.sources) {
            for (const time of source.buckets.keys()) {
                if (time < Math.floor(now / 60000) * 60000 - 3600000) {
                    source.buckets.delete(time);
                }
            }
            if (now - Date.parse(source.lastReceivedAt) >= 3600000) {
                this.sources.delete(id);
            }
        }
        for (const [id, sample] of this.processes) {
            if (now - Date.parse(sample.sampledAt) >= 3600000) {
                this.processes.delete(id);
            }
        }
    }
}

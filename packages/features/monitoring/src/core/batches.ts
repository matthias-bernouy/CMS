import type { Bucket } from "../interfaces/Window";
import { HISTOGRAM_BOUNDS_MS, metricBatch, metricsQuery } from "../schemas/metrics";
import type { MetricBatch, MetricsQuery } from "../schemas/metrics";

export class MonitoringError extends Error {
    constructor(readonly code: "INVALID_INPUT" | "FORBIDDEN" | "BATCH_CONFLICT" | "CAPACITY_EXCEEDED") {
        super(code);
    }
}
export function validateBatch(input: MetricBatch, now: number): MetricBatch {
    const batch = metricBatch.parse(input);
    const time = Date.parse(batch.minute);
    const sampledAt = Date.parse(batch.process.sampledAt);
    const minimum = batch.histogram.reduce(
        (sum, count, index) => sum + count * (index ? HISTOGRAM_BOUNDS_MS[index - 1]! : 0),
        0,
    );
    const maximum = batch.histogram.reduce((sum, count, index) => sum + count * HISTOGRAM_BOUNDS_MS[index]!, 0);
    if (
        time % 60000 !== 0 ||
        time < now - 3600000 ||
        time > now + 60000 ||
        batch.clientErrors + batch.serverErrors > batch.count ||
        batch.histogram.reduce((a, b) => a + b, 0) !== batch.count ||
        batch.durationSumMs < minimum ||
        batch.durationSumMs > maximum ||
        !Number.isFinite(sampledAt) ||
        sampledAt < now - 3600000 ||
        sampledAt > now + 60000
    ) {
        throw new MonitoringError("INVALID_INPUT");
    }
    return batch;
}
export function validateQuery(input: MetricsQuery, now: number): MetricsQuery {
    const query = metricsQuery.parse(input);
    const from = Date.parse(query.from);
    const to = Date.parse(query.to);
    if (
        from >= to ||
        to - from > 3600000 ||
        to > now + 1000 ||
        from < Math.floor(now / 60000) * 60000 - 3600000 ||
        from % 60000 !== 0 ||
        to % 60000 !== 0 ||
        query.intervalSeconds % 60 !== 0 ||
        new Set(query.instanceIds).size !== query.instanceIds.length
    ) {
        throw new MonitoringError("INVALID_INPUT");
    }
    return query;
}
export function histogramP95(histogram: readonly number[]) {
    const target = Math.ceil(histogram.reduce((a, b) => a + b, 0) * 0.95);
    if (!target) {
        return 0;
    }
    let count = 0;
    for (const [index, value] of histogram.entries()) {
        count += value;
        if (count >= target) {
            return HISTOGRAM_BOUNDS_MS[index]!;
        }
    }
    return 120000;
}

export function emptyBucket(): Bucket {
    return {
        count: 0,
        clientErrors: 0,
        serverErrors: 0,
        durationSumMs: 0,
        histogram: HISTOGRAM_BOUNDS_MS.map(() => 0),
    };
}

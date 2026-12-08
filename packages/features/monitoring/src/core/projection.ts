import type { MetricPoint } from "../schemas/results";
import type { MetricsQuery } from "../schemas/metrics";
import type { Bucket, Source } from "../interfaces/Window";
import { emptyBucket, histogramP95 } from "./batches";

export function projectMetrics(
    query: MetricsQuery,
    sourceStates: ReadonlyMap<string, Source>,
    startedAt: string,
    rejectedBatches: number,
    now: number,
) {
    const from = Date.parse(query.from);
    const to = Date.parse(query.to);
    const width = query.intervalSeconds * 1000;
    const points: MetricPoint[] = [];
    let droppedRequests = 0;
    let missingMinutes = false;
    const sources = query.instanceIds.map((instanceId) => {
        const source = sourceStates.get(instanceId);
        droppedRequests = Math.min(Number.MAX_SAFE_INTEGER, droppedRequests + (source?.droppedRequests ?? 0));
        for (let time = from; time < to; time += 60000) {
            missingMinutes ||= !source?.buckets.has(time);
        }
        const grouped = new Map<number, Bucket>();
        for (const [time, bucket] of source?.buckets ?? []) {
            if (time < from || time >= to) {
                continue;
            }
            const start = from + Math.floor((time - from) / width) * width;
            const group = grouped.get(start) ?? emptyBucket();
            group.count += bucket.count;
            group.clientErrors += bucket.clientErrors;
            group.serverErrors += bucket.serverErrors;
            group.durationSumMs += bucket.durationSumMs;
            bucket.histogram.forEach((value, index) => {
                group.histogram[index]! += value;
            });
            grouped.set(start, group);
        }
        for (const [time, bucket] of grouped) {
            points.push({
                instanceId,
                time: new Date(time).toISOString(),
                requests: bucket.count,
                clientErrors: bucket.clientErrors,
                serverErrors: bucket.serverErrors,
                requestsPerSecond: bucket.count / (Math.min(width, to - time) / 1000),
                meanMs: bucket.count ? bucket.durationSumMs / bucket.count : 0,
                p95Ms: histogramP95(bucket.histogram),
            });
        }
        return {
            instanceId,
            status:
                source && now - Date.parse(source.lastReceivedAt) < 90000
                    ? ("available" as const)
                    : ("unavailable" as const),
            lastReceivedAt: source?.lastReceivedAt ?? null,
        };
    });
    return {
        startedAt: startedAt,
        from: query.from,
        to: query.to,
        retentionSeconds: 3600 as const,
        latency: "response-headers-histogram-upper-bound-v1" as const,
        partial:
            missingMinutes ||
            Date.parse(startedAt) > from ||
            sources.some((source) => source.status !== "available") ||
            droppedRequests > 0 ||
            rejectedBatches > 0,
        rejectedBatches: rejectedBatches,
        droppedRequests,
        sources,
        points: points.sort((a, b) => a.time.localeCompare(b.time) || a.instanceId.localeCompare(b.instanceId)),
    };
}

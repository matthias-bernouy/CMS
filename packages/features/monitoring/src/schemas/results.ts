import { z, contractString } from "@bernouy/ulvia-sdk";
import { identity, processSample, timestamp } from "./metrics";

const count = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
const metricPoint = z.strictObject({
    instanceId: identity,
    time: timestamp,
    requests: count,
    clientErrors: count,
    serverErrors: count,
    requestsPerSecond: z.number().min(0),
    meanMs: z.number().min(0),
    p95Ms: z.number().min(0),
});
export const metricsResult = z.strictObject({
    startedAt: timestamp,
    from: timestamp,
    to: timestamp,
    retentionSeconds: z.int().min(3600).max(3600),
    latency: z.literal("response-headers-histogram-upper-bound-v1"),
    partial: z.boolean(),
    rejectedBatches: count,
    droppedRequests: count,
    sources: z
        .array(
            z.strictObject({
                instanceId: identity,
                status: contractString({ maxLength: 16, enum: ["available", "unavailable"] }),
                lastReceivedAt: timestamp.nullable(),
            }),
        )
        .max(16),
    points: z.array(metricPoint).max(960),
});
export const processesResult = z.strictObject({
    scope: z.literal("shared-processes"),
    samples: z
        .array(
            processSample.extend({
                service: contractString({ maxLength: 32, enum: ["cms-edge", "ulvia-provider"] }),
                stale: z.boolean(),
            }),
        )
        .max(33),
});

export type MetricPoint = z.infer<typeof metricPoint>;

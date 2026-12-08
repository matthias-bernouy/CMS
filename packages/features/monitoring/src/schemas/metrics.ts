import { z, contractString } from "@bernouy/ulvia-sdk";

export const HISTOGRAM_BOUNDS_MS = [
    1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 120000,
] as const;
export const timestamp = contractString({ maxLength: 32, format: "date-time" });
export const identity = contractString({ minLength: 1, maxLength: 128 });
export const processSample = z.strictObject({
    nodeId: contractString({ maxLength: 36, format: "uuid" }),
    sampledAt: timestamp,
    uptimeSeconds: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
    cpuPercent: z.number().min(0).max(100000),
    residentBytes: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
});
export const metricBatch = z.strictObject({
    id: contractString({ maxLength: 36, format: "uuid" }),
    minute: timestamp,
    count: z.int().min(0).max(1000000),
    clientErrors: z.int().min(0).max(1000000),
    serverErrors: z.int().min(0).max(1000000),
    durationSumMs: z.number().min(0).max(120000000000),
    histogram: z.array(z.int().min(0).max(1000000)).length(HISTOGRAM_BOUNDS_MS.length),
    droppedRequests: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
    process: processSample,
});
export const metricsQuery = z.strictObject({
    instanceIds: z.array(identity).min(1).max(16).readonly(),
    from: timestamp,
    to: timestamp,
    intervalSeconds: z.int().min(60).max(3600),
});
export type MetricBatch = z.infer<typeof metricBatch>;
export type MetricsQuery = z.infer<typeof metricsQuery>;
export type ProcessSample = z.infer<typeof processSample>;

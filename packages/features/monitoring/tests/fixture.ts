import type { MetricBatch, ProcessSample } from "../src/schemas/metrics";
import { HISTOGRAM_BOUNDS_MS } from "../src/schemas/metrics";
export const now = Date.parse("2026-12-08T12:30:00.000Z");
export const processSample: ProcessSample = {
    nodeId: "00000000-0000-4000-8000-000000000001",
    sampledAt: new Date(now).toISOString(),
    uptimeSeconds: 100,
    cpuPercent: 12,
    residentBytes: 123456,
};
export function batch(count = 1): MetricBatch {
    return {
        id: crypto.randomUUID(),
        minute: "2026-12-08T12:29:00.000Z",
        count,
        clientErrors: 0,
        serverErrors: 0,
        durationSumMs: count * 10,
        histogram: HISTOGRAM_BOUNDS_MS.map((_, index) => (index === 4 ? count : 0)),
        droppedRequests: 0,
        process: { ...processSample },
    };
}
export const query = {
    instanceIds: ["a", "b"],
    from: "2026-12-08T12:29:00.000Z",
    to: "2026-12-08T12:30:00.000Z",
    intervalSeconds: 60,
};

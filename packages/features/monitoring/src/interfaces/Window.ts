import type { MetricBatch } from "../schemas/metrics";
export type Bucket = Pick<MetricBatch, "count" | "clientErrors" | "serverErrors" | "durationSumMs" | "histogram">;
export interface Source {
    lastReceivedAt: string;
    buckets: Map<number, Bucket>;
    droppedRequests: number;
}

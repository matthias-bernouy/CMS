import { defineFeature, z } from "@bernouy/ulvia-sdk";
import { ClusterLogsError } from "@bernouy/observability/cluster";
import { ObservabilityError } from "@bernouy/observability";
import { MonitoringError } from "../core/batches";
import { CONTRACT_ID } from "./policy";
import { queryLogs, getLog, aggregateLogs } from "./logs";
import { appendMetrics, queryMetrics, queryProcesses } from "./metrics";

export const monitoringFeature = defineFeature({
    contractId: CONTRACT_ID,
    version: "1.0.0",
    publisherId: "ulvia",
    name: "Control Monitoring",
    description:
        "Control-authorized journal federation and bounded unsampled HTTP metrics; shared process resource measurements.",
    catalogue: { icon: "activity", categories: ["administration", "observability"] },
    documents: new URL("../../docs/", import.meta.url),
    capabilities: [queryLogs, getLog, aggregateLogs, appendMetrics, queryMetrics, queryProcesses],
    mapError: (cause) => ({
        code:
            cause instanceof MonitoringError || cause instanceof ClusterLogsError
                ? cause.code
                : cause instanceof z.ZodError || (cause instanceof ObservabilityError && cause.code === "INVALID_INPUT")
                  ? "INVALID_INPUT"
                  : "CORE_UNAVAILABLE",
        output: { message: "The monitoring request could not be completed." },
    }),
});
export type { MonitoringServices } from "../interfaces/Monitoring";

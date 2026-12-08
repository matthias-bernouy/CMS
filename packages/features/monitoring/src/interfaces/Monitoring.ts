import type { ClusterLogs } from "@bernouy/observability/cluster";
import type { MetricsWindow } from "../core/MetricsWindow";
import type { ProcessSample } from "../schemas/metrics";

export interface MonitoringServices {
    readonly monitoring: {
        readonly authority: { assertAdministrator(actor: { instanceId: string; subjectId: string }): Promise<void> };
        readonly logs: Pick<ClusterLogs, "query" | "get" | "aggregate">;
        readonly metrics: Pick<MetricsWindow, "append" | "query" | "processSamples">;
        readonly process: () => ProcessSample;
    };
}

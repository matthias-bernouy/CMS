import type { ProviderRuntimeReport } from "@bernouy/ulvia-providers/installations";
import { MetricCollector } from "@bernouy/monitoring";
import type { ProcessSample } from "@bernouy/monitoring";
import { runWithoutRequestContext } from "@bernouy/http-runner/observability";
import type { createEdgeGateway } from "../gateway/createEdgeGateway";

const nodeId = crypto.randomUUID();
let previous = process.cpuUsage();
let time = performance.now();
let sample: ProcessSample = {
    nodeId,
    sampledAt: new Date().toISOString(),
    uptimeSeconds: process.uptime(),
    cpuPercent: 0,
    residentBytes: process.memoryUsage().rss,
};
function processSample(): ProcessSample {
    const now = performance.now();
    if (now - time >= 1000) {
        const usage = process.cpuUsage();
        sample = {
            nodeId,
            sampledAt: new Date().toISOString(),
            uptimeSeconds: process.uptime(),
            cpuPercent: Math.min(
                100000,
                Math.max(
                    0,
                    ((usage.user - previous.user + usage.system - previous.system) / ((now - time) * 1000)) * 100,
                ),
            ),
            residentBytes: process.memoryUsage().rss,
        };
        previous = usage;
        time = now;
    }
    return sample;
}
export async function connectMetrics(
    gateway: ReturnType<typeof createEdgeGateway>,
    report: Pick<ProviderRuntimeReport, "implementations">,
) {
    const native = report.implementations.find(
        (pin) => pin.contractId === "ulvia/cms.monitoring" && pin.status === "ready",
    );
    if (!native) {
        return undefined;
    }
    const route = await gateway.resolveCapability("ulvia/cms.monitoring", "metrics.append");
    if (!route || route.version !== native.version) {
        // Host process telemetry must stay on the exact protected native selection.
        return undefined;
    }
    return runWithoutRequestContext(
        () =>
            new MetricCollector({
                process: processSample,
                send: async (batch) => {
                    const result = await gateway.invoker.invoke({
                        siteId: "default",
                        contractId: "ulvia/cms.monitoring",
                        capabilityId: "metrics.append",
                        input: batch,
                        actor: { kind: "system", serviceId: "cms-edge" },
                    });
                    if (
                        result.kind !== "success" ||
                        !result.output ||
                        typeof result.output !== "object" ||
                        !("accepted" in result.output) ||
                        result.output.accepted !== true
                    ) {
                        throw new Error("Metric batch was not acknowledged");
                    }
                },
            }),
    );
}

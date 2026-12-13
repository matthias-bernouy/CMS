import type { ProviderRuntimeReport } from "@bernouy/ulvia-sources/execution/installations";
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
    report: Pick<ProviderRuntimeReport, "implementations" | "providerId" | "instanceId" | "account">,
    hostingOrigin: string,
) {
    const native = report.implementations.find(
        (pin) => pin.contractId === "ulvia/cms.monitoring" && pin.status === "ready",
    );
    if (!native) {
        return undefined;
    }
    const route = await gateway.resolveTarget("ulvia/cms.monitoring");
    if (
        !route ||
        route.providerId !== report.providerId ||
        route.endpoint !== hostingOrigin ||
        route.accountId !== report.account.id ||
        route.instanceId !== report.instanceId ||
        route.version !== native.version ||
        route.digest !== native.digest
    ) {
        // Host process telemetry must stay on the exact protected native selection.
        return undefined;
    }
    const { providerId: _, ...expectedTarget } = route;
    return runWithoutRequestContext(
        () =>
            new MetricCollector({
                process: processSample,
                send: async (batch) => {
                    const result = await gateway.invoker.invoke({
                        expectedTarget,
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

export function sourceMetrics(append: (input: unknown) => Promise<unknown>) {
    return runWithoutRequestContext(
        () =>
            new MetricCollector({
                process: processSample,
                send: async (batch) => {
                    const result = await append(batch);
                    if (!result || typeof result !== "object" || !("accepted" in result) || result.accepted !== true) {
                        throw new Error("Metric batch was not acknowledged");
                    }
                },
            }),
    );
}

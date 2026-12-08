import { machineInvocation } from "../gateway/machine";
import { assertCondition } from "../queries/types";
import type { GatewayContext } from "../gateway/context";
import type { Variant } from "../../capabilities/types";

export const MONITORING_CONTRACT = "ulvia/cms.monitoring";
export function metricBatch(now: number) {
    return {
        id: crypto.randomUUID(),
        minute: new Date(now - 60000).toISOString(),
        count: 16,
        clientErrors: 2,
        serverErrors: 1,
        durationSumMs: 160,
        histogram: [0, 0, 0, 0, 16, ...Array.from({ length: 13 }, () => 0)],
        droppedRequests: 0,
        process: {
            nodeId: "00000000-0000-4000-8000-000000000099",
            sampledAt: new Date().toISOString(),
            uptimeSeconds: 100,
            cpuPercent: 1,
            residentBytes: 1024,
        },
    };
}
export async function monitoringDataset(machine: GatewayContext, capability: string, variant: Variant) {
    const now = Math.floor(Date.now() / 60000) * 60000;
    const append = async (input: ReturnType<typeof metricBatch>) => {
        const result = await (await machineInvocation(machine, MONITORING_CONTRACT, "metrics.append"))(input);
        assertCondition(result.observation.validated, "monitoring-metric-fixture");
    };
    const batch = metricBatch(now);
    await append(batch);
    let from = now - 300000;
    let to = now;
    if (capability === "metrics.query" && ["large", "history"].includes(variant)) {
        from = now - 3600000;
        const minutes = variant === "large" ? Array.from({ length: 58 }, (_, index) => index + 2) : [50];
        for (const minute of minutes) {
            await append({ ...metricBatch(now), minute: new Date(now - minute * 60000).toISOString() });
        }
    }
    if (capability === "processes.query" && ["large", "history"].includes(variant)) {
        const nodes = variant === "large" ? Array.from({ length: 25 }, (_, index) => index + 1) : [100];
        for (const node of nodes) {
            await append({
                ...metricBatch(now),
                process: {
                    ...batch.process,
                    nodeId: `00000000-0000-4000-8000-${String(node).padStart(12, "0")}`,
                    sampledAt: new Date(Date.now() - (variant === "history" ? 600000 : 0)).toISOString(),
                },
            });
        }
    }
    const event = `performance.monitoring.${crypto.randomUUID().replaceAll("-", "")}`;
    const entries: { id: string; time: string; level: string; event: string; attributes: { password: string } }[] = [];
    const logs = async (count: number) => {
        const values = Array.from({ length: count }, () => ({
            id: crypto.randomUUID(),
            time: new Date(from + 30000).toISOString(),
            level: "info",
            event,
            attributes: { password: "never-store-this" },
        }));
        for (let index = 0; index < values.length; index += 50) {
            const result = await (await machineInvocation(machine, "ulvia/cms.observability", "logs.append"))({
                entries: values.slice(index, index + 50),
            });
            assertCondition(result.observation.validated, "monitoring-journal-fixture");
        }
        entries.push(...values);
    };
    if (capability.startsWith("logs.")) {
        if (variant === "history") {
            from = now - 7 * 86400000;
            to = from + 3600000;
        }
        await logs(variant === "large" ? 200 : 1);
    }
    return {
        filter: {
            instanceIds: [machine.environment.stack.instanceId],
            from: new Date(from).toISOString(),
            to: new Date(to).toISOString(),
        },
        event,
        entries,
        async invalidate() {
            if (capability.startsWith("logs.")) {
                await logs(1);
            } else {
                await append({
                    ...metricBatch(now),
                    process: {
                        ...batch.process,
                        residentBytes: 2048,
                        sampledAt: new Date(Date.now() + 1000).toISOString(),
                    },
                });
            }
        },
    };
}

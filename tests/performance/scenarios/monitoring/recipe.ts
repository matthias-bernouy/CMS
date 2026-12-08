import { metricBatch, monitoringDataset, MONITORING_CONTRACT as CONTRACT } from "./dataset";
import { repositoryApi } from "../../../integration/instance/repository/client";
import { scenarioClient } from "../../harness/clients/session";
import { gatewayContext } from "../gateway/context";
import { machineInvocation } from "../gateway/machine";
import { assertCondition, requireRecord } from "../queries/types";
import type { CapabilityInventory, Variant } from "../../capabilities/types";
import type { QueryEnvironment } from "../queries/execute";
import type { PreparedSample } from "../../harness/execution/samples";

export async function prepareMonitoring(
    inventory: CapabilityInventory,
    environment: QueryEnvironment,
    capability: string,
    variant: Variant,
): Promise<PreparedSample> {
    const control = environment.stack.control;
    assertCondition(control);
    const actor = await repositoryApi(control.origin).session(
        control.administrator.email,
        control.administrator.password,
    );
    const client = scenarioClient(inventory, { origin: control.origin, cookie: actor.cookie, token: "" });
    const ordinary = scenarioClient(inventory, environment.main);
    const machine = await gatewayContext(inventory, environment);
    const batch = metricBatch(Math.floor(Date.now() / 60000) * 60000);
    const append = await machineInvocation(machine, CONTRACT, "metrics.append");
    if (capability === "metrics.append") {
        return {
            send: async () =>
                (await append(batch, (value) => assertCondition(requireRecord(value).accepted === true))).observation,
            verify: async () => {
                const refusal = await ordinary(CONTRACT, capability, "http", batch);
                assertCondition(
                    !refusal.observation.validated && refusal.observation.status === 403,
                    "monitoring-user-ingestion-leak",
                );
            },
        };
    }
    const dataset = await monitoringDataset(machine, capability, variant);
    const { filter, event, entries } = dataset;
    const entry = entries[0];
    const input =
        capability === "processes.query"
            ? {}
            : capability === "metrics.query"
              ? { ...filter, intervalSeconds: 60 }
              : capability === "logs.get"
                ? { instanceId: environment.stack.instanceId, id: entry!.id }
                : capability === "logs.aggregate"
                  ? { ...filter, event, groupBy: "instanceId" }
                  : { ...filter, event, limit: 200 };
    let minimumRequests = 16;
    if (variant === "invalidation") {
        const before = await client(CONTRACT, capability, "http", input);
        assertCondition(before.observation.validated, "monitoring-invalidation-baseline");
        if (capability === "metrics.query") {
            const points = requireRecord(before.output).points;
            assertCondition(Array.isArray(points));
            minimumRequests += points.reduce((sum, point) => sum + Number(requireRecord(point).requests), 0);
        }
        await dataset.invalidate();
    }
    const send = () =>
        client(CONTRACT, capability, "http", input, (value) => {
            const output = requireRecord(value);
            if (capability === "processes.query") {
                assertCondition(
                    output.scope === "shared-processes" && Array.isArray(output.samples) && output.samples.length > 0,
                );
                if (variant === "history") {
                    assertCondition(
                        output.samples.some((sample) => requireRecord(sample).stale === true),
                        "monitoring-stale-process",
                    );
                }
                if (variant === "large") {
                    assertCondition(output.samples.length >= 26, "monitoring-process-cardinality");
                }
                if (variant === "invalidation") {
                    assertCondition(
                        output.samples.some(
                            (sample) =>
                                requireRecord(sample).nodeId === batch.process.nodeId &&
                                requireRecord(sample).residentBytes === 2048,
                        ),
                        "monitoring-process-refresh",
                    );
                }
            } else if (capability === "metrics.query") {
                assertCondition(
                    Array.isArray(output.points) &&
                        typeof output.partial === "boolean" &&
                        output.retentionSeconds === 3600,
                );
                if (variant === "cold") {
                    assertCondition(output.partial === true, "monitoring-restart-coverage");
                }
                if (variant !== "cold") {
                    assertCondition(
                        output.points.some((point) => requireRecord(point).instanceId === environment.stack.instanceId),
                    );
                    const count = output.points.reduce((sum, point) => sum + Number(requireRecord(point).requests), 0);
                    assertCondition(count >= minimumRequests, "monitoring-counter-refresh");
                    if (variant === "large") {
                        assertCondition(output.points.length >= 59, "monitoring-metric-volume");
                    }
                    if (variant === "history") {
                        assertCondition(
                            output.points.some(
                                (point) => Date.parse(String(requireRecord(point).time)) < Date.now() - 1800000,
                            ),
                            "monitoring-history-window",
                        );
                    }
                }
            } else if (capability === "logs.get") {
                assertCondition(entries.some((entry) => requireRecord(output.entry).id === entry.id));
            } else if (capability === "logs.aggregate") {
                assertCondition(output.total === entries.length);
            } else {
                assertCondition(
                    Array.isArray(output.items) &&
                        output.items.length === entries.length &&
                        output.items.every((item) => entries.some((entry) => entry.id === requireRecord(item).id)),
                );
            }
        });
    return {
        send: async () => (await send()).observation,
        verify: async () => {
            const refusal = await ordinary(CONTRACT, capability, "http", input);
            assertCondition(
                !refusal.observation.validated && refusal.observation.status === 403,
                "monitoring-cross-instance-authority-leak",
            );
        },
    };
}

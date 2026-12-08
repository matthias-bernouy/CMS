import { z } from "@bernouy/ulvia-sdk";
import { metricBatch, metricsQuery } from "../schemas/metrics";
import { metricsResult, processesResult } from "../schemas/results";
import { MonitoringError } from "../core/batches";
import { CONTRACT_ID, authorize, bindings, controlRead, defineCapability, errors } from "./policy";

export const appendMetrics = defineCapability({
    id: "metrics.append",
    access: "admin",
    description: "Receive an idempotent bounded HTTP metric batch from this instance's authenticated Edge machine.",
    behavior: { effect: "command", execution: "sync", idempotency: "natural", sensitive: true },
    input: metricBatch,
    output: z.strictObject({ accepted: z.boolean() }),
    errors,
    docs: ["overview.md"],
    bindings: bindings("metrics.append", true),
    execute: ({ context, services, input }) => {
        if (
            !context.invocation ||
            context.invocation.contractId !== CONTRACT_ID ||
            context.subjectId ||
            context.rootRequestId ||
            context.systemServiceId !== "cms-edge" ||
            context.sourceInstallationId ||
            context.controlAuthority ||
            context.delegation
        ) {
            throw new MonitoringError("FORBIDDEN");
        }
        return services.monitoring.metrics.append(context.invocation.instanceId, input);
    },
});
export const queryMetrics = defineCapability({
    id: "metrics.query",
    access: "admin",
    description:
        "Compare actual HTTP counts, error counts and capped header latency for up to sixteen instances over at most one hour.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: metricsQuery,
    output: metricsResult,
    errors,
    docs: ["overview.md"],
    authorize,
    bindings: bindings("metrics.query"),
    execute: ({ context, services, input }) =>
        controlRead(context, services, () => services.monitoring.metrics.query(input)),
});
export const queryProcesses = defineCapability({
    id: "processes.query",
    access: "admin",
    description:
        "Read current shared Provider and reporting Edge process CPU and resident memory, without per-instance attribution.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: z.strictObject({}),
    output: processesResult,
    errors,
    docs: ["overview.md"],
    authorize,
    bindings: bindings("processes.query"),
    execute: ({ context, services }) =>
        controlRead(context, services, () => services.monitoring.metrics.processSamples(services.monitoring.process())),
});

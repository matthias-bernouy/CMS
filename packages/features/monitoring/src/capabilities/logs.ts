import {
    clusterQueryInputSchema,
    clusterQueryOutputSchema,
    clusterGetInputSchema,
    clusterGetOutputSchema,
    clusterAggregateInputSchema,
    clusterAggregateOutputSchema,
} from "@bernouy/observability/cluster/schemas";
import { authorize, bindings, controlRead, defineCapability, errors } from "./policy";

export const queryLogs = defineCapability({
    id: "logs.query",
    access: "admin",
    description:
        "Search up to sixteen instance journals as a current Control administrator, with explicit partial coverage.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: clusterQueryInputSchema,
    output: clusterQueryOutputSchema,
    errors,
    docs: ["overview.md"],
    authorize,
    bindings: bindings("logs.query"),
    execute: ({ context, services, input }) =>
        controlRead(context, services, () => services.monitoring.logs.query(input)),
});
export const getLog = defineCapability({
    id: "logs.get",
    access: "admin",
    description: "Read one redacted journal entry from an exact instance as a current Control administrator.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: clusterGetInputSchema,
    output: clusterGetOutputSchema,
    errors,
    docs: ["overview.md"],
    authorize,
    bindings: bindings("logs.get"),
    execute: ({ context, services, input }) =>
        controlRead(context, services, () => services.monitoring.logs.get(input)),
});
export const aggregateLogs = defineCapability({
    id: "logs.aggregate",
    access: "admin",
    description: "Count retained diagnostics across selected instances. These counts are not request metrics.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: clusterAggregateInputSchema,
    output: clusterAggregateOutputSchema,
    errors,
    docs: ["overview.md"],
    authorize,
    bindings: bindings("logs.aggregate"),
    execute: ({ context, services, input }) =>
        controlRead(context, services, () => services.monitoring.logs.aggregate(input)),
});

import { createHash } from "node:crypto";
/** Durable child identifiers permit read-only reconciliation; they never authorize replay. */
export function childId(runId: string, operationId: string): string {
    const digest = createHash("sha256")
        .update(JSON.stringify([runId, operationId]))
        .digest("hex");
    return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}
/** Model-chosen keys belong to one run, so unrelated conversations cannot replay each other's resources. */
export function taskIdempotencyKey(runId: string, contractId: string, capabilityId: string, key: string): string {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(key)) {
        throw new Error("Invalid SDK idempotency key");
    }
    return `agent-${createHash("sha256")
        .update(JSON.stringify([runId, contractId, capabilityId, key]))
        .digest("hex")}`;
}

import { currentTraceContext, runWithTraceContext } from "@bernouy/logging/tracing";
import type { TraceContext } from "@bernouy/logging";
/** A resumed task ignores unrelated ambient HTTP traces, retaining its original causal root. */
export function withAgentTrace<T>(retained: TraceContext | undefined, operation: () => T): T {
    const ambient = currentTraceContext();
    const parent = retained ? (ambient?.traceId === retained.traceId ? ambient : retained) : ambient;
    const spanId = crypto.randomUUID();
    return runWithTraceContext(
        { traceId: parent?.traceId ?? spanId, spanId, ...(parent ? { parentSpanId: parent.spanId } : {}) },
        operation,
    );
}

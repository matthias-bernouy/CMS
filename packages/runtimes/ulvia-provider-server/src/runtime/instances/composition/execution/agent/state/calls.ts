import { beforeDispatchBackoff } from "./recovery/backpressure";
import { withAgentTrace } from "./identity";
import { currentTraceContext } from "@bernouy/logging/tracing";
import type { CaptureEvidence } from "../../stores/diagnostics/composition";
import { TaskRequestNotStarted } from "@bernouy/agent-runtime";
import type { createProviderGateway } from "../../../../../gateway/createProviderGateway";
import type { agentGateway } from "../gateway";
export class SystemCapabilityRefusal extends Error {
    constructor(
        contract: string,
        capability: string,
        readonly code: string,
    ) {
        super(`System capability ${contract}/${capability} refused (${code})`);
    }
}
export class SystemOperationUncertain extends Error {
    constructor(
        readonly contractId: string,
        readonly capabilityId: string,
        readonly id: string,
        readonly state: string,
    ) {
        super(
            contractId === "ulvia/llm"
                ? `Inference ${id} ended ${state}; its output and usage need reconciliation. No CMS tool was dispatched from this response. Inspect inference.adapter.failed operator diagnostics.`
                : `System operation ${contractId}/${capabilityId} ${id} ended ${state}; reconcile the retained job before continuing.`,
        );
    }
}
export function systemCalls(
    gateway: Awaited<ReturnType<typeof createProviderGateway>>,
    client: ReturnType<typeof agentGateway>,
    signal: AbortSignal,
    capture?: CaptureEvidence,
) {
    const states = new Map<string, string>();
    const performInvoke = async (contractId: string, capabilityId: string, input: unknown, cleanup = false) => {
        const dispatchSignal = cleanup ? AbortSignal.timeout(120000) : signal;
        dispatchSignal.throwIfAborted();
        const release = await gateway.invoker.resolveContract({ siteId: gateway.siteId, contractId });
        const behavior = release.release.capabilities.find((capability) => capability.id === capabilityId)?.behavior;
        const record = descriptionNeedsEvidence(capabilityId);
        if (record) {
            await capture?.("system.request", { contractId, capabilityId, input });
        }
        const idempotencyKey =
            behavior?.effect === "command" && behavior.idempotency === "keyed" ? crypto.randomUUID() : undefined;
        const result = await beforeDispatchBackoff(
            async () =>
                gateway.invoker.invoke({
                    trace: currentTraceContext() ?? client.trace?.(),
                    siteId: gateway.siteId,
                    contractId,
                    capabilityId,
                    input,
                    actor: await (cleanup ? client.cleanupProvider() : client.provider()),
                    ...(idempotencyKey ? { idempotencyKey } : {}),
                    signal: dispatchSignal,
                }),
            dispatchSignal,
            async (milliseconds) => {
                await capture?.("system.backpressure", { contractId, capabilityId, milliseconds, dispatched: false });
            },
        );
        if (record) {
            await capture?.("system.result", { contractId, capabilityId, result });
        }
        if (result.kind === "declared-error") {
            throw new SystemCapabilityRefusal(contractId, capabilityId, result.errorCode);
        }
        if (result.kind !== "success") {
            throw new Error(`System capability ${contractId}/${capabilityId} failed`);
        }
        const output = result.output as Record<string, unknown>;
        if (!record && typeof output.state === "string") {
            const key = JSON.stringify([contractId, capabilityId, input]);
            if (states.get(key) !== output.state) {
                await capture?.("system.job.state", { contractId, capabilityId, input, job: output });
                if (states.size >= 128) {
                    states.clear();
                }
                states.set(key, output.state);
            }
        }
        return output;
    };
    const invoke = (...args: Parameters<typeof performInvoke>) =>
        withAgentTrace(client.trace?.(), () => performInvoke(...args));
    const poll = async (contractId: string, capabilityId: string, input: unknown) => {
        for (;;) {
            const job = await invoke(contractId, capabilityId, input);
            if (job.state === "succeeded") {
                const output = JSON.parse(String(job.outputJson));
                if (output?.retained === false) {
                    throw new TaskRequestNotStarted(
                        "This confirmed operation result has expired. Inspect current resources; no operation was repeated.",
                    );
                }
                return output;
            }
            if (job.state === "failed") {
                if (contractId === "ulvia/sandbox") {
                    return {
                        output: JSON.stringify({
                            codeSubmitted: false,
                            operationState: "refused-before-dispatch",
                            guidance:
                                "The queued workspace request was refused before dispatch. Inspect workspace state and continue with a corrected proposal; no previous code was replayed.",
                        }),
                        error: null,
                    };
                }
                throw new TaskRequestNotStarted("The queued system request was refused before dispatch.");
            }
            if (job.state !== "queued" && job.state !== "running") {
                throw new SystemOperationUncertain(
                    contractId,
                    capabilityId,
                    String(
                        (input as Record<string, unknown>).requestId ??
                            (input as Record<string, unknown>).executionId ??
                            "unknown",
                    ),
                    String(job.state),
                );
            }
            const deadline = Date.parse(String(job.deadlineAt));
            if (!Number.isFinite(deadline)) {
                throw new Error("System operation is missing its authoritative deadline");
            }
            // Allow the worker to stop its child and persist the terminal receipt.
            if (Date.now() > deadline + 10000) {
                throw new SystemOperationUncertain(
                    contractId,
                    capabilityId,
                    String(
                        (input as Record<string, unknown>).requestId ?? (input as Record<string, unknown>).executionId,
                    ),
                    String(job.state),
                );
            }
            await new Promise<void>((resolve, reject) => {
                const cancel = () => {
                    clearTimeout(timer);
                    reject(signal.reason ?? new Error("Run cancelled"));
                };
                const timer = setTimeout(() => {
                    signal.removeEventListener("abort", cancel);
                    resolve();
                }, 2000);
                signal.addEventListener("abort", cancel, { once: true });
                if (signal.aborted) {
                    cancel();
                }
            });
        }
    };
    return { invoke, poll };
}

function descriptionNeedsEvidence(capabilityId: string) {
    return !(capabilityId.endsWith(".get") || capabilityId === "workspaces.executions.next-sequence");
}

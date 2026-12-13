import type { AgentRecord } from "@bernouy/agents";
import type { JobStore } from "@bernouy/system-jobs";
import type { TaskDecision } from "@bernouy/agent-runtime";
import { validateTaskCheckpoint } from "@bernouy/agent-runtime";
import type { RetainedAgentAuthority } from "../../authority";
import { executionEvidence } from "../context";
import { childId } from "../identity";
import { workspaceLogicalCode } from "../../media/executionCode";
/** Read an exact owned terminal receipt. Never submit the old operation or infer success from an absent receipt. */
export async function reconcileAgentOperation(
    record: Readonly<AgentRecord>,
    jobs: JobStore,
    instanceId: string,
    siteId: string,
) {
    const state = structuredClone(record.checkpoint),
        run = record.conversation.runs.at(-1);
    if (!state || state.version !== 2 || !state.pending || !record.contextJson || !run) {
        return null;
    }
    const retained: RetainedAgentAuthority = JSON.parse(record.contextJson),
        pin = JSON.parse(retained.pin);
    if (
        !Array.isArray(pin) ||
        typeof pin[0] !== "string" ||
        retained.context.invocation?.instanceId !== instanceId ||
        retained.context.siteId !== siteId
    ) {
        throw new Error("Foreign Agent recovery owner");
    }
    const pending = state.pending;
    const job = await jobs.get(JSON.stringify([instanceId, siteId, pin[0]]), childId(run.id, pending.id));
    if (job && job.kind !== (pending.kind === "execution" ? "sandbox.workspace-executions" : "llm.requests")) {
        throw new Error("Agent recovery receipt kind mismatch");
    }
    if (!job && pending.kind !== "execution") {
        return null;
    }
    if (pending.kind === "execution" && job && ["queued", "running"].includes(job.state)) {
        state.status = "running";
        return state;
    }
    if (pending.kind === "execution") {
        const input = job ? JSON.parse(job.inputJson) : {};
        const code =
            typeof input.code === "string"
                ? workspaceLogicalCode(input.code)
                : state.nextDecision?.kind === "execute"
                  ? state.nextDecision.code
                  : null;
        if (code === null) {
            return null;
        }
        if (state.nextDecision?.kind === "execute" && state.nextDecision.code !== code) {
            throw new Error("Execution recovery source does not match the retained proposal");
        }
        const output = job?.state === "succeeded" && job.outputJson ? JSON.parse(job.outputJson) : null;
        state.observations.push({
            executionId: pending.id,
            code,
            output:
                output && output.retained !== false
                    ? executionEvidence(output, pending.id)
                    : JSON.stringify({
                          outcome: job?.state === "failed" ? "refused-before-dispatch" : "unconfirmed",
                          operationState: job?.state ?? "receipt-missing",
                          executionId: job?.id ?? childId(run.id, pending.id),
                          guidance:
                              "The previous JavaScript was not replayed. Inspect current resources and operation receipts, continue independent authorized work and state what remains unverified.",
                      }),
        });
        state.nextDecision = null;
    } else if (!job) {
        return null;
    } else if (job.state === "failed") {
        state.observations.push({
            review: "The previous model request was refused before dispatch. No action was replayed.",
        });
        state.nextDecision = null;
    } else {
        if (job.state !== "succeeded" || !job.outputJson) {
            return null;
        }
        const output = JSON.parse(job.outputJson);
        if (output.retained === false) {
            return null;
        }
        const value = JSON.parse(output.text),
            usage = output.usage;
        if (!usage || [usage.input, usage.output].some((v) => !Number.isSafeInteger(v) || v < 0)) {
            throw new Error("Invalid recovered model usage");
        }
        state.usage.input += usage.input;
        state.usage.output += usage.output;
        if (pending.kind === "model") {
            if (
                typeof value.memory !== "string" ||
                value.memory.length > 8000 ||
                !["execute", "finish"].includes(value.kind)
            ) {
                throw new Error("Invalid recovered durable decision");
            }
            const decision: TaskDecision =
                value.kind === "execute"
                    ? { kind: "execute", code: value.code, text: value.text, memory: value.memory }
                    : { kind: "finish", outcome: value.outcome, text: value.text, memory: value.memory };
            state.nextDecision = decision;
            if (typeof value.memory === "string") {
                state.memory = value.memory;
            }
        } else {
            const decision = state.nextDecision;
            if (
                !decision ||
                decision.kind !== "finish" ||
                typeof value.accepted !== "boolean" ||
                typeof value.reason !== "string"
            ) {
                throw new Error("Invalid recovered review");
            }
            if (value.accepted) {
                state.result = { outcome: decision.outcome, text: decision.text };
            } else {
                state.observations.push({ review: value.reason });
            }
            state.nextDecision = null;
        }
    }
    state.pending = null;
    state.usageUncertain = false;
    state.status = state.result?.outcome ?? "paused";
    state.revision++;
    validateTaskCheckpoint(state);
    return state;
}

import type { Job, JobStore } from "@bernouy/system-jobs";
import type { AgentRecord } from "@bernouy/agents";
import { validateTaskCheckpoint } from "@bernouy/agent-runtime";
import type { PiState } from "../../engines/pi/state";
import { childId } from "../identity";
import { reconcileAgentOperation } from "./operation";

export async function meterInference(job: Readonly<Job>) {
    if (job.state === "succeeded" && job.outputJson) {
        const usage = JSON.parse(job.outputJson).usage;
        if (
            !Number.isSafeInteger(usage?.input) ||
            !Number.isSafeInteger(usage?.output) ||
            usage.input < 0 ||
            usage.output < 0
        ) {
            return null;
        }
        return {
            input: usage.input,
            output: usage.output,
            note: "Confirmed inference usage retained; its unapplied decision was discarded during recovery.",
        };
    }
    if (
        job.state === "uncertain" &&
        /^INFERENCE_STOPPED_(?:TIMEOUT|INTERRUPTED|TRANSPORT|PROCESS_EXIT|INVALID_EVENTS|INVALID_RESULT|MISSING_USAGE)$/u.test(
            job.error?.code ?? "",
        ) &&
        Date.now() >= Date.parse(job.updatedAt) + 2000
    ) {
        return {
            input: 512000,
            output: 32768,
            note: "Local inference child stopped without usable output. Exact usage is unknown; the full admission ceiling was charged conservatively, not measured. A fresh inference may continue; no CMS tool was dispatched from the discarded response.",
        };
    }
    return job.state === "failed" ? { input: 0, output: 0, note: "Inference refused before dispatch." } : null;
}

/** Only an exact stopped inference can be retired. A fresh review uses a new child ID and the same proposal. */
export async function reconcileReview(
    record: Readonly<AgentRecord>,
    jobs: JobStore,
    instanceId: string,
    siteId: string,
    pi?: { state: PiState; save(): Promise<void> },
) {
    const state = structuredClone(record.checkpoint),
        run = record.conversation.runs.at(-1);
    if (
        state?.version !== 2 ||
        state.pending?.kind !== "review" ||
        state.nextDecision?.kind !== "finish" ||
        !run ||
        !record.contextJson
    ) {
        return null;
    }
    const retained = JSON.parse(record.contextJson),
        pin = JSON.parse(retained.pin);
    if (
        !Array.isArray(pin) ||
        pin.length !== 3 ||
        typeof pin[0] !== "string" ||
        retained.context.siteId !== siteId ||
        retained.context.invocation?.instanceId !== instanceId
    ) {
        throw new Error("Foreign review receipt");
    }
    const action = pi?.state.action;
    if (
        pi &&
        (pi.state.pin !== retained.pin ||
            pi.state.runId !== run.id ||
            action?.name !== "finish_task" ||
            action.text !== state.nextDecision.text ||
            action.outcome !== state.nextDecision.outcome ||
            pi.state.pendingModel ||
            pi.state.ready)
    ) {
        throw new Error("Mismatched completion proposal");
    }
    const requestId = childId(run.id, state.pending.id);
    const expectedOwner = JSON.stringify([instanceId, siteId, pin[0]]);
    const job = await jobs.get(expectedOwner, requestId);
    if (!job || job.owner !== expectedOwner || job.id !== requestId || job.kind !== "llm.requests") {
        return null;
    }
    const usage = await meterInference(job);
    if (!usage) {
        return null;
    }
    const cancelled = run.state === "cancelled";
    const next =
        job.state === "succeeded" && !cancelled
            ? await reconcileAgentOperation(record, jobs, instanceId, siteId)
            : state;
    if (!next || next.version !== 2) {
        return null;
    }
    if (next === state) {
        next.usage.input += usage.input;
        next.usage.output += usage.output;
        next.pending = null;
        next.usageUncertain = false;
        next.revision++;
        next.status = "paused";
        next.observations.push({ review: usage.note });
        if (cancelled) {
            next.nextDecision = null;
        } else {
            next.steps++;
        }
    }
    validateTaskCheckpoint(next);
    if (pi && action) {
        pi.state.usage = { ...next.usage };
        if (cancelled || job.state === "succeeded") {
            action.result = JSON.stringify({
                accepted: !!next.result,
                reason: next.result
                    ? "Verified"
                    : cancelled
                      ? "Cancelled"
                      : JSON.parse(JSON.parse(job.outputJson!).text).reason,
                usage: { input: usage.input, output: usage.output },
            });
            pi.state.finished = cancelled || !!next.result;
        }
        await pi.save();
    }
    return next;
}

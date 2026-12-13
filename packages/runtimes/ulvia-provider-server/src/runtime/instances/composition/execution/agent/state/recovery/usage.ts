import type { AgentStore } from "@bernouy/agents";
import type { JobStore } from "@bernouy/system-jobs";
import type { RetainedAgentAuthority } from "../../authority";
import { childId } from "../identity";
/** Reconcile only metering from completed private child jobs; never resume model decisions or tool execution. */
export async function reconcileAgentUsage(
    store: AgentStore,
    jobs: JobStore,
    instanceId: string,
    siteId: string,
    after: string | null = null,
) {
    const page = await store.unsettled(after, 2);
    for (const record of page.items) {
        const run = record.conversation.runs.at(-1),
            checkpoint = record.checkpoint,
            pending = checkpoint?.pending;
        if (
            !run ||
            run.state === "running" ||
            !run.usageUncertain ||
            !checkpoint ||
            !pending ||
            (checkpoint.version === 2 &&
                pending.kind === "review" &&
                ["paused", "cancelled", "failed"].includes(run.state)) ||
            !record.contextJson ||
            !["model", "review"].includes(pending.kind)
        ) {
            continue;
        }
        const retained: RetainedAgentAuthority = JSON.parse(record.contextJson);
        const pin = JSON.parse(retained.pin);
        if (
            !Array.isArray(pin) ||
            pin.length !== 3 ||
            typeof pin[0] !== "string" ||
            retained.context.invocation?.instanceId !== instanceId ||
            retained.context.siteId !== siteId
        ) {
            throw new Error("Invalid retained metering owner");
        }
        const job = await jobs.get(JSON.stringify([instanceId, siteId, pin[0]]), childId(run.id, pending.id));
        if (!job || job.kind !== "llm.requests" || !["succeeded", "failed"].includes(job.state)) {
            continue;
        }
        const usage = job.state === "succeeded" ? JSON.parse(job.outputJson!).usage : { input: 0, output: 0 };
        if (
            !usage ||
            [
                usage.input,
                usage.output,
                checkpoint.usage.input + usage.input,
                checkpoint.usage.output + usage.output,
            ].some((value) => !Number.isSafeInteger(value) || value < 0)
        ) {
            throw new Error("Invalid late model metering");
        }
        checkpoint.usage.input += usage.input;
        checkpoint.usage.output += usage.output;
        checkpoint.pending = null;
        checkpoint.usageUncertain = false;
        checkpoint.revision++;
        run.usage = { ...checkpoint.usage };
        run.usageUncertain = false;
        if (run.events.length < 256) {
            run.events.push({
                at: new Date().toISOString(),
                type: "usage.reconciled",
                text: "Late inference usage recorded without resuming this task.",
            });
        }
        const revision = record.conversation.revision++;
        record.conversation.updatedAt = new Date().toISOString();
        await store.replace(record, revision, "recovery");
    }
    return page.nextCursor;
}

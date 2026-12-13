import type { AgentOptions, AgentRecord, AgentRun } from "../../interfaces/Agents";
import { validateTaskCheckpoint } from "@bernouy/agent-runtime";
import { appendActivity } from "../history/activity";
/** Only an exact runtime reconciliation receipt can reopen interrupted inference. Cancelled runs only settle their receipt; they never resume. */
export async function recoverPausedAgents(
    options: AgentOptions,
    after: string | null,
    launch: (record: AgentRecord, run: AgentRun) => void,
) {
    const page = await options.store.unsettled(after, 2);
    for (const record of page.items) {
        try {
            const run = record.conversation.runs.at(-1),
                pending = record.checkpoint?.pending;
            if (
                record.lease ||
                !run ||
                !["paused", "failed", "cancelled"].includes(run.state) ||
                !run.usageUncertain ||
                (pending?.kind !== "model" && pending?.kind !== "review")
            ) {
                continue;
            }
            await options.authority.current(record.contextJson!);
            const checkpoint = await options.reconcile?.(structuredClone(record));
            if (
                !checkpoint ||
                checkpoint.pending ||
                checkpoint.usageUncertain ||
                (checkpoint.status !== "paused" && !checkpoint.result)
            ) {
                continue;
            }
            validateTaskCheckpoint(checkpoint);
            const cancelled = run.state === "cancelled";
            record.checkpoint = checkpoint;
            const completed = !!checkpoint.result && !cancelled;
            run.steps = checkpoint.steps;
            if (checkpoint.result && completed) {
                run.state = checkpoint.result.outcome === "completed" ? "succeeded" : checkpoint.result.outcome;
                run.error = null;
                record.conversation.messages.push({ role: "assistant", text: checkpoint.result.text });
            } else if (!cancelled) {
                run.state = "running";
                run.error = null;
            }
            run.usage = { ...checkpoint.usage };
            run.usageUncertain = false;
            appendActivity(
                record.conversation,
                run,
                cancelled ? "usage.reconciled" : "inference.reconciled",
                cancelled
                    ? "Cancelled inference receipt settled. The cancelled task was not resumed."
                    : "Interrupted inference reconciled by an exact host receipt. No CMS operation was repeated.",
                true,
            );
            if (!cancelled && !completed) {
                record.lease = {
                    id: crypto.randomUUID(),
                    ...options.executor,
                    expiresAt: (options.now ?? Date.now)() + (options.leaseMilliseconds ?? 60000),
                    cancelRequested: false,
                };
            }
            const revision = record.conversation.revision++;
            record.conversation.updatedAt = new Date().toISOString();
            await options.authority.current(record.contextJson!);
            if ((await options.store.replace(record, revision, "recovery")) && !cancelled && !completed) {
                launch(record, run);
            }
        } catch (error) {
            options.recoveryFailed?.(record.conversation.id, error);
        }
    }
    return page.nextCursor;
}

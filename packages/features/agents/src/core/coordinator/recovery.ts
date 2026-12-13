import type { AgentOptions, AgentRecord, AgentRun } from "../../interfaces/Agents";
import { recoverTaskCheckpoint } from "@bernouy/agent-runtime";
import { AgentError } from "../errors";
export async function recoverInterruptedAgents(
    options: AgentOptions,
    active: ReadonlyMap<string, AbortController>,
    stopping: boolean,
    launch: (record: AgentRecord, run: AgentRun) => void,
) {
    const now = options.now ?? Date.now;
    for (const record of await options.store.interrupted(options.executor.hostId, options.executor.epoch, now(), 2)) {
        const run = record.conversation.runs.at(-1),
            lease = record.lease;
        if (lease?.kind === "workspace") {
            continue;
        }
        if (!run || run.state !== "running" || !lease || !record.checkpoint) {
            throw new AgentError("CORE_UNAVAILABLE", "Invalid interrupted agent state");
        }
        if (active.has(run.id)) {
            continue;
        }
        if (
            lease.expiresAt > now() &&
            (lease.hostId !== options.executor.hostId || lease.epoch === options.executor.epoch)
        ) {
            continue;
        }
        let authorityRefused = false;
        let receiptRefused = false;
        if (record.checkpoint.version === 2 && !lease.cancelRequested && !stopping) {
            try {
                await options.authority.current(record.contextJson!);
            } catch {
                authorityRefused = true;
            }
        }
        if (record.checkpoint.version === 2 && !lease.cancelRequested && !stopping && !authorityRefused) {
            let reconciled: AgentRecord["checkpoint"] | undefined;
            try {
                reconciled =
                    record.checkpoint.pending || record.checkpoint.usageUncertain
                        ? await options.reconcile?.(structuredClone(record))
                        : record.checkpoint;
            } catch {
                receiptRefused = true;
            }
            if (reconciled) {
                record.checkpoint = reconciled;
                if (reconciled.pending?.kind === "execution" && reconciled.status === "running") {
                    // The exact owned child is still live. Poll again; never submit its source a second time.
                    continue;
                }
            }
            if (
                reconciled &&
                !reconciled.pending &&
                !reconciled.usageUncertain &&
                ["running", "paused"].includes(reconciled.status)
            ) {
                record.checkpoint = reconciled;
                record.lease = {
                    ...lease,
                    id: crypto.randomUUID(),
                    hostId: options.executor.hostId,
                    epoch: options.executor.epoch,
                    expiresAt: (options.now ?? Date.now)() + (options.leaseMilliseconds ?? 60000),
                };
                const revision = record.conversation.revision++;
                if (await options.store.replace(record, revision, "recovery")) {
                    launch(record, run);
                }
                continue;
            }
        }
        record.checkpoint = recoverTaskCheckpoint(record.checkpoint);
        record.checkpoint.revision++;
        if (record.checkpoint.result && ["completed", "blocked", "needs_input"].includes(record.checkpoint.status)) {
            const localTerminationFenced =
                lease.hostId === options.executor.hostId && lease.epoch !== options.executor.epoch;
            run.state = localTerminationFenced
                ? record.checkpoint.result.outcome === "completed"
                    ? "succeeded"
                    : record.checkpoint.result.outcome
                : "paused";
            record.conversation.messages.push({ role: "assistant", text: record.checkpoint.result.text });
        } else {
            run.state = "paused";
        }
        if (!record.checkpoint.result && (lease.cancelRequested || authorityRefused || receiptRefused)) {
            run.state = lease.cancelRequested ? "cancelled" : "blocked";
        }
        run.steps = record.checkpoint.steps;
        run.usage = { ...record.checkpoint.usage };
        run.usageUncertain = record.checkpoint.usageUncertain;
        run.error =
            run.state === "succeeded"
                ? null
                : receiptRefused
                  ? "The retained child receipt could not be validated. No action was replayed; inspect affected resources."
                  : authorityRefused
                    ? "Current task authority was refused during recovery. No action was replayed."
                    : lease.cancelRequested
                      ? "Cancellation was retained across the host restart. Inspect already submitted effects."
                      : "The previous worker was interrupted. No action was replayed; confirm cleanup before continuing.";
        record.lease = null;
        const revision = record.conversation.revision++;
        record.conversation.updatedAt = new Date().toISOString();
        await options.store.replace(record, revision, "recovery");
    }
}

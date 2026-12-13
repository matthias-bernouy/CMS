import type { AgentOptions, AgentRecord, AgentRun } from "../../interfaces/Agents";
import { TaskRequestNotStarted, runTask } from "@bernouy/agent-runtime";
import { parseAgentHead } from "../records";
import { AgentError } from "../errors";
import { appendActivity } from "../history/activity";
export async function executeAgent(
    options: AgentOptions,
    record: AgentRecord,
    run: AgentRun,
    control: {
        change(mutate: () => void): Promise<void>;
        stopping(): boolean;
        open(controller: AbortController, durable: boolean): void;
        close(): void;
    },
) {
    const durable = record.checkpoint?.version === 2;
    const now = options.now ?? Date.now;
    const leaseMilliseconds = options.leaseMilliseconds ?? 60000;
    const limits = durable
        ? { ...options.limits, maxContextChars: 64000, maxSteps: null, maxTokens: null }
        : options.limits;
    const controller = new AbortController();
    control.open(controller, durable);
    const timer = durable ? null : setTimeout(() => controller.abort(), options.maximumSeconds * 1000);
    const lease = record.lease!;
    let ports: Awaited<ReturnType<AgentOptions["ports"]>> | undefined;
    const authorize = async () => {
        controller.signal.throwIfAborted();
        await options.authority.current(record.contextJson!);
        const storedHead = await options.store.head(record.owner, record.conversation.id);
        const current = storedHead ? parseAgentHead(storedHead) : null;
        if (current?.lease?.id !== lease.id || current.lease.expiresAt <= now()) {
            throw new AgentError("FORBIDDEN");
        }
        if (current.lease.cancelRequested) {
            controller.abort();
        }
        controller.signal.throwIfAborted();
        if (durable && current.lease.expiresAt - now() < leaseMilliseconds / 2) {
            await control.change(() => {
                record.lease!.expiresAt = now() + leaseMilliseconds;
            });
        }
    };
    let finishing = false;
    let checking = false;
    const monitor = setInterval(() => {
        if (checking || controller.signal.aborted) {
            return;
        }
        checking = true;
        void authorize()
            .catch((error) => {
                if (!finishing) {
                    controller.abort(error);
                }
            })
            .finally(() => {
                checking = false;
            });
    }, 1000);
    monitor.unref();
    const event = async (type: string, text: string) => {
        let historyFailed = false;
        if (durable && options.history) {
            try {
                await options.history.append(record.owner, record.conversation.id, run.id, {
                    at: new Date().toISOString(),
                    type,
                    text,
                });
            } catch {
                historyFailed = true;
            }
        }
        await control.change(() => {
            if (historyFailed) {
                appendActivity(
                    record.conversation,
                    run,
                    "history.unavailable",
                    "Detailed activity could not be retained. Inspect current resources; the bounded preview and task outcome remain available.",
                );
            }
            appendActivity(record.conversation, run, type, text, durable);
        });
    };
    let state: AgentRun["state"] = "failed";
    let failure: string | null = null;
    let answer: string | undefined;
    let handingOff = false;
    try {
        await authorize();
        await event(
            run.events.some((event) => event.type === "run.started") ? "run.resumed" : "run.started",
            JSON.stringify({ limits, maximumSeconds: durable ? null : options.maximumSeconds }),
        );
        ports = await options.ports(structuredClone(record), controller.signal, event, authorize);
        const result = await runTask(
            record.checkpoint!,
            limits,
            {
                ...ports,
                shouldYield: () => durable && control.stopping(),
                authorize,
                progress: (text) => event("progress", text),
                save: async (checkpoint, expected) => {
                    await control.change(() => {
                        if ((record.checkpoint?.revision ?? 0) !== expected) {
                            throw new AgentError("REVISION_CONFLICT");
                        }
                        record.checkpoint = checkpoint;
                        run.steps = checkpoint.steps;
                        run.usage = { ...checkpoint.usage };
                        run.usageUncertain = checkpoint.usageUncertain;
                    });
                    if (durable) {
                        await options.checkpointed?.(structuredClone(record));
                    }
                },
            },
            controller.signal,
        );
        state = result.status === "completed" ? "succeeded" : result.status === "running" ? "paused" : result.status;
        answer = result.result?.text;
        handingOff = durable && control.stopping() && result.status === "paused" && result.pending === null;
    } catch (error) {
        state = error instanceof TaskRequestNotStarted ? "blocked" : controller.signal.aborted ? "cancelled" : "failed";
        failure = error instanceof Error ? error.message.slice(0, 1024) : "Execution failed";
    } finally {
        finishing = true;
        controller.abort();
        if (timer) {
            clearTimeout(timer);
        }
        clearInterval(monitor);
        let cleanupFailed = false;
        try {
            await ports?.close();
        } catch (cleanup) {
            handingOff = false;
            cleanupFailed = true;
            const cleanupMessage =
                cleanup instanceof Error
                    ? `Cleanup requires reconciliation: ${cleanup.message}`.slice(0, 1024)
                    : "Cleanup requires reconciliation";
            failure ??= cleanupMessage;
            await event("cleanup.failed", cleanupMessage).catch(() => {});
        }
        const awaitingExecution =
            durable && !cleanupFailed && state === "failed" && record.checkpoint?.pending?.kind === "execution";
        const awaitingInference =
            durable &&
            state === "failed" &&
            (record.checkpoint?.pending?.kind === "model" || record.checkpoint?.pending?.kind === "review") &&
            record.checkpoint.usageUncertain;
        if (awaitingInference) {
            state = "paused";
        }
        const terminalEvent = awaitingExecution
            ? "execution.interrupted"
            : awaitingInference
              ? "inference.interrupted"
              : "run.finished";
        try {
            if (!handingOff && durable && options.history) {
                await options.history
                    .append(record.owner, record.conversation.id, run.id, {
                        at: new Date().toISOString(),
                        type: terminalEvent,
                        text: JSON.stringify({ state }),
                    })
                    .catch(() => {});
            }
            if (handingOff) {
                await event(
                    "run.handoff",
                    "The host handed off this task at a confirmed checkpoint; no action was repeated.",
                );
                return;
            }
            // Keep the running lease until physical cleanup finishes. No new task may overlap it.
            await control.change(() => {
                if (durable) {
                    appendActivity(record.conversation, run, terminalEvent, JSON.stringify({ state }), true);
                } else {
                    run.events.push({
                        at: new Date().toISOString(),
                        type: terminalEvent,
                        text: JSON.stringify({ state }),
                    });
                }
                if (record.lease?.cancelRequested && (awaitingInference || awaitingExecution)) {
                    state = "cancelled";
                    failure = "Cancelled during interruption.";
                }
                run.state = awaitingExecution && state !== "cancelled" ? "running" : state;
                run.error = failure;
                run.usageUncertain = record.checkpoint?.usageUncertain ?? true;
                const message =
                    answer ??
                    (state === "paused"
                        ? "The run paused at its context, step or token budget. Review the saved progress before continuing."
                        : state === "cancelled"
                          ? "The run was cancelled. Review its final status and activity before continuing."
                          : "The run stopped before completing the request. Its final status and activity contain the available failure information.");
                if (!awaitingInference && !awaitingExecution) {
                    record.conversation.messages.push({ role: "assistant", text: message });
                }
                if (awaitingExecution && state !== "cancelled") {
                    // The coordinator retires before another host reconciles the exact pending receipt.
                    record.lease!.expiresAt = now() + 5000;
                } else {
                    record.lease = null;
                }
            });
            if (durable) {
                await options.checkpointed?.(structuredClone(record));
            }
        } finally {
            control.close();
        }
    }
}

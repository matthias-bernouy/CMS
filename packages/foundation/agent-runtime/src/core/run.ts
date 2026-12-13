import { TaskRequestNotStarted } from "./refusal";
import type { TaskCheckpoint, TaskDecision, TaskLimits, TaskPorts } from "../interfaces/task";
import { validateCheckpoint } from "./validation";
import { charge, validateLimits } from "./state";

/** A host serializes ownership with a durable lease/CAS; no model proposal grants authority. */
export async function runTask(
    initial: TaskCheckpoint,
    limits: TaskLimits,
    ports: TaskPorts,
    signal: AbortSignal,
): Promise<TaskCheckpoint> {
    validateLimits(limits);
    validateCheckpoint(initial);
    const state = structuredClone(initial);
    if (JSON.stringify(state.observations).length > limits.maxContextChars && !ports.compact) {
        throw new Error("Task context requires explicit compaction before resuming");
    }
    let checkpointFailed = false;
    let dispatchStarted: "model" | "review" | "execution" | null = null;
    if (state.pending || state.usageUncertain || !["running", "paused"].includes(state.status)) {
        throw new Error("Task cannot run without an unambiguous reconciled checkpoint");
    }
    const save = async () => {
        const revision = state.revision;
        state.revision++;
        try {
            await ports.save(structuredClone(state), revision);
        } catch (error) {
            checkpointFailed = true;
            throw error;
        }
    };
    const authorize = async () => {
        signal.throwIfAborted();
        await ports.authorize(signal);
        signal.throwIfAborted();
    };
    const compact = async () => {
        if (
            JSON.stringify(state.observations).length <= limits.maxContextChars &&
            (state.version === 1 || state.observations.length < 128)
        ) {
            return true;
        }
        if (!ports.compact) {
            return false;
        }
        // Persist the completed operation before changing its model-visible projection.
        await save();
        await authorize();
        const projected = await ports.compact(structuredClone(state.observations), limits.maxContextChars, signal);
        await authorize();
        validateCheckpoint({ ...state, observations: projected });
        if (
            (state.version === 1
                ? projected.length !== state.observations.length
                : projected.length < Math.min(2, state.observations.length) ||
                  projected.length > state.observations.length) ||
            projected.some((item, index) => {
                const previous = state.observations[index + state.observations.length - projected.length]!;
                return "executionId" in previous
                    ? "review" in item || !("executionId" in item) || item.executionId !== previous.executionId
                    : !("review" in item) || "executionId" in item;
            }) ||
            JSON.stringify(projected).length > limits.maxContextChars
        ) {
            throw new Error("Invalid context compaction projection");
        }
        state.observations = projected;
        await save();
        return true;
    };
    const withinBudget = () =>
        (limits.maxSteps === null || state.steps < limits.maxSteps) &&
        (limits.maxTokens === null || state.usage.input + state.usage.output < limits.maxTokens);
    const validate = (decision: TaskDecision) => {
        if (
            !decision ||
            typeof decision.text !== "string" ||
            decision.text.length > limits.maxResponseChars ||
            !["execute", "finish"].includes(decision.kind)
        ) {
            throw new Error("Invalid model decision");
        }
        if (
            decision.kind === "execute" &&
            (typeof decision.code !== "string" || !decision.code.trim() || decision.code.length > limits.maxCodeChars)
        ) {
            throw new Error("Invalid code proposal");
        }
        if (
            decision.kind === "finish" &&
            (!["completed", "blocked", "needs_input"].includes(decision.outcome) || !decision.text.trim())
        ) {
            throw new Error("Invalid terminal task result");
        }
    };
    state.status = "running";
    try {
        while (withinBudget()) {
            if (ports.shouldYield?.()) {
                break;
            }
            if (!(await compact())) {
                break;
            }
            await authorize();
            let decision = state.version === 2 ? state.nextDecision : null;
            if (!decision) {
                state.steps++;
                state.pending = { kind: "model", id: `model:${state.steps}` };
                await save();
                await authorize();
                dispatchStarted = "model";
                const proposal = await ports.decide(structuredClone(state), signal);
                charge(state, proposal.usage);
                state.pending = null;
                dispatchStarted = null;
                await save();
                await authorize();
                validate(proposal.decision);
                if (limits.maxTokens !== null && state.usage.input + state.usage.output >= limits.maxTokens) {
                    break;
                }
                decision = proposal.decision;
                if (state.version === 2) {
                    if (decision.memory !== undefined) {
                        if (typeof decision.memory !== "string" || decision.memory.length > 8000) {
                            throw new Error("Invalid task working memory");
                        }
                        state.memory = decision.memory;
                    }
                    state.nextDecision = decision;
                    await save();
                }
            }
            if (ports.shouldYield?.()) {
                break;
            }
            if (decision.kind === "execute") {
                if (decision.text) {
                    await ports.progress(decision.text);
                }
                const id = `execution:${state.steps}`;
                state.pending = { kind: "execution", id };
                await save();
                await authorize();
                dispatchStarted = "execution";
                const result = await ports.execute(id, decision.code, signal);
                if (typeof result.output !== "string" || result.output.length > limits.maxOutputChars) {
                    throw new Error("Execution output exceeds task limits");
                }
                state.observations.push({
                    executionId: id,
                    code: decision.code,
                    output: result.uncertain
                        ? JSON.stringify({
                              outcome: "unconfirmed",
                              observation: result.output,
                              guidance:
                                  "Inspect current resources and continue independent work. Do not replay the previous action blindly.",
                          }).slice(0, limits.maxOutputChars)
                        : result.output,
                });
                state.pending = null;
                if (state.version === 2) {
                    state.nextDecision = null;
                }
                dispatchStarted = null;
            } else {
                state.pending = { kind: "review", id: `review:${state.steps}` };
                await save();
                await authorize();
                dispatchStarted = "review";
                const review = await ports.review(structuredClone(state), decision, signal);
                charge(state, review.usage);
                state.pending = null;
                dispatchStarted = null;
                await save();
                await authorize();
                if (
                    typeof review.accepted !== "boolean" ||
                    typeof review.reason !== "string" ||
                    review.reason.length > limits.maxResponseChars
                ) {
                    throw new Error("Invalid completion review");
                }
                if (review.accepted) {
                    if (state.version === 2) {
                        state.nextDecision = null;
                    }
                    state.result = { outcome: decision.outcome, text: decision.text };
                    state.status = decision.outcome;
                    await save();
                    return state;
                }
                state.observations.push({ review: review.reason });
                if (state.version === 2) {
                    state.nextDecision = null;
                }
            }
            if (!(await compact())) {
                break;
            }
            await save();
        }
        state.status = "paused";
        await save();
        return state;
    } catch (error) {
        if (checkpointFailed) {
            throw error;
        }
        if (error instanceof TaskRequestNotStarted) {
            state.status = "paused";
            state.pending = null;
        } else if (dispatchStarted === "execution") {
            // Retain the exact pending ID for receipt reconciliation, never resubmit its decision.
            state.status = "paused";
        } else {
            state.status = "paused";
            state.usageUncertain ||= dispatchStarted !== null;
            if (dispatchStarted === null) {
                state.pending = null;
            }
        }
        await save();
        throw error;
    }
}

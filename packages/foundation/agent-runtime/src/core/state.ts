import { validateCheckpoint } from "./validation";
import type { TaskCheckpoint, TaskLimits, TokenUsage } from "../interfaces/task";
export function newTaskCheckpoint(durable = false): TaskCheckpoint {
    return {
        ...(durable ? { version: 2 as const, memory: "", nextDecision: null } : { version: 1 as const }),
        revision: 0,
        status: "running",
        steps: 0,
        usage: { input: 0, output: 0 },
        usageUncertain: false,
        pending: null,
        observations: [],
    };
}
export function validateLimits(limits: TaskLimits): void {
    if (
        !limits ||
        Object.keys(limits).length !== 6 ||
        [limits.maxContextChars, limits.maxCodeChars, limits.maxOutputChars, limits.maxResponseChars].some(
            (value) => !Number.isSafeInteger(value) || value < 1,
        ) ||
        [limits.maxSteps, limits.maxTokens].some(
            (value) => value !== null && (!Number.isSafeInteger(value) || value < 1),
        ) ||
        limits.maxContextChars > 4 * 1024 * 1024 ||
        limits.maxCodeChars > 128 * 1024 ||
        limits.maxOutputChars > 1024 * 1024 ||
        limits.maxResponseChars > 64 * 1024
    ) {
        throw new Error("Invalid task resource limits");
    }
}
export function charge(checkpoint: TaskCheckpoint, usage: TokenUsage): void {
    if (!usage || [usage.input, usage.output].some((value) => !Number.isSafeInteger(value) || value < 0)) {
        throw new Error("Model usage must contain nonnegative safe integers");
    }
    const input = checkpoint.usage.input + usage.input;
    const output = checkpoint.usage.output + usage.output;
    if (!Number.isSafeInteger(input) || !Number.isSafeInteger(output) || !Number.isSafeInteger(input + output)) {
        throw new Error("Model usage overflow");
    }
    checkpoint.usage = { input, output };
}
/** An interrupted execution cannot be replayed; unknown model billing needs reconciliation. */
export function recoverTaskCheckpoint(value: TaskCheckpoint): TaskCheckpoint {
    const checkpoint = structuredClone(value);
    validateCheckpoint(checkpoint);
    if (checkpoint.pending) {
        if (checkpoint.pending.kind === "execution") {
            checkpoint.status = "paused";
        } else if (["model", "review"].includes(checkpoint.pending.kind)) {
            checkpoint.status = "paused";
            checkpoint.usageUncertain = true;
        } else {
            throw new Error("Invalid pending task operation");
        }
    } else if (["running", "uncertain"].includes(checkpoint.status)) {
        checkpoint.status = "paused";
    }
    return checkpoint;
}

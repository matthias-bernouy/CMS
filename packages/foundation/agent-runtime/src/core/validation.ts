import type { TaskCheckpoint } from "../interfaces/task";
export function validateCheckpoint(state: TaskCheckpoint): void {
    if (
        !state ||
        ![1, 2].includes(state.version) ||
        !Number.isSafeInteger(state.revision) ||
        state.revision < 0 ||
        !Number.isSafeInteger(state.steps) ||
        state.steps < 0 ||
        (state.version === 1 && state.steps > 256) ||
        typeof state.usageUncertain !== "boolean" ||
        !Array.isArray(state.observations) ||
        state.observations.length > 256 ||
        !["running", "paused", "uncertain", "completed", "blocked", "needs_input"].includes(state.status) ||
        !state.usage ||
        [state.usage.input, state.usage.output].some((value) => !Number.isSafeInteger(value) || value < 0) ||
        !Number.isSafeInteger(state.usage.input + state.usage.output) ||
        state.pending === undefined
    ) {
        throw new Error("Invalid persisted task checkpoint");
    }
    if (
        state.version === 2 &&
        (typeof state.memory !== "string" || state.memory.length > 8000 || state.nextDecision === undefined)
    ) {
        throw new Error("Invalid durable task continuation");
    }
    if (state.version === 2 && state.nextDecision !== null) {
        const decision = state.nextDecision;
        if (
            !decision ||
            typeof decision.text !== "string" ||
            decision.text.length > 65536 ||
            (decision.kind === "execute"
                ? typeof decision.code !== "string" || decision.code.length > 131072
                : decision.kind !== "finish" || !["completed", "blocked", "needs_input"].includes(decision.outcome))
        ) {
            throw new Error("Invalid retained task decision");
        }
    }
    if (
        state.pending &&
        (!["model", "execution", "review"].includes(state.pending.kind) ||
            typeof state.pending.id !== "string" ||
            !state.pending.id ||
            state.pending.id.length > 128)
    ) {
        throw new Error("Invalid pending task operation");
    }
    for (const observation of state.observations) {
        if (
            !observation ||
            typeof observation !== "object" ||
            ("review" in observation
                ? typeof observation.review !== "string" || observation.review.length > 65536
                : typeof observation.executionId !== "string" ||
                  observation.executionId.length > 128 ||
                  typeof observation.code !== "string" ||
                  observation.code.length > 128 * 1024 ||
                  typeof observation.output !== "string" ||
                  observation.output.length > 1024 * 1024)
        ) {
            throw new Error("Invalid persisted task observation");
        }
    }
    if (new TextEncoder().encode(JSON.stringify(state)).byteLength > 5 * 1024 * 1024) {
        throw new Error("Task checkpoint byte limit exceeded");
    }
    if (
        state.result &&
        (state.pending ||
            state.result.outcome !== state.status ||
            typeof state.result.text !== "string" ||
            !state.result.text.trim() ||
            state.result.text.length > 65536 ||
            !["completed", "blocked", "needs_input"].includes(state.result.outcome))
    ) {
        throw new Error("Invalid persisted task outcome");
    }
    if (["completed", "blocked", "needs_input"].includes(state.status) && !state.result) {
        throw new Error("Missing terminal task result");
    }
}

/** Missing async context grants no authority; reject the call without discarding the healthy VM. */
export function unscopedFrameReply(frame: Record<string, unknown>, executionId: string) {
    if (frame.executionId === executionId) {
        return { kind: "current" as const };
    }
    if (frame.executionId === undefined && frame.type === "log") {
        return { kind: "omit-log" as const };
    }
    if (
        frame.executionId === undefined &&
        frame.type === "call" &&
        Number.isSafeInteger(frame.id) &&
        Number(frame.id) > 0
    ) {
        return {
            kind: "refused" as const,
            reply: {
                type: "result",
                id: frame.id,
                error: "SDK call refused before dispatch: this imported module has no execution context. Export a helper function and call it from the main JavaScript execution, passing SDK callbacks as arguments. Do not call the SDK at module top level.",
            },
        };
    }
    return { kind: "retired" as const };
}

/** RPC frames are consumed serially, so only retained logs contribute to aggregate output memory. */
export function executionOutputBytes(frame: Record<string, unknown>, previous: number) {
    const bytes = Buffer.byteLength(JSON.stringify(frame));
    if (bytes > 128 * 1024) {
        throw new Error("MicroVM control frame byte limit exceeded");
    }
    const next = previous + (frame.type === "log" ? bytes : 0);
    if (next > 6 * 1024 * 1024) {
        throw new Error("Execution output byte ceiling exceeded");
    }
    return next;
}

export type Observation = { atMs: number; type: string; id?: string; itemType?: string; tool?: string };
/** Observable execution waves, not an inference-request counter. */
export function summarizeTimeline(events: readonly Observation[], durationMs: number) {
    const active = new Set<string>();
    let waveStart = 0;
    let toolWaitMs = 0;
    let toolCalls = 0;
    let toolWaves = 0;
    let maxConcurrentTools = 0;
    let firstToolAtMs: number | null = null;
    for (const event of events) {
        if (!event.id || !["mcp_tool_call", "command_execution"].includes(event.itemType ?? "")) {
            continue;
        }
        if (event.type === "item.started" && !active.has(event.id)) {
            if (!active.size) {
                waveStart = event.atMs;
                toolWaves++;
            }
            firstToolAtMs ??= event.atMs;
            toolCalls++;
            active.add(event.id);
            maxConcurrentTools = Math.max(maxConcurrentTools, active.size);
        } else if (event.type === "item.completed" && active.delete(event.id) && !active.size) {
            toolWaitMs += event.atMs - waveStart;
        }
    }
    if (active.size) {
        toolWaitMs += durationMs - waveStart;
    }
    return {
        toolCalls,
        toolWaves,
        maxConcurrentTools,
        firstToolAtMs,
        toolWaitMs,
        outsideToolWaitMs: Math.max(0, durationMs - toolWaitMs),
        unfinishedTools: active.size,
        inferenceRequests: null,
    };
}

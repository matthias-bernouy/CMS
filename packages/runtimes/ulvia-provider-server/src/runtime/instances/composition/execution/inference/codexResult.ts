export type CodexDiagnostic = {
    reason:
        | "timeout"
        | "interrupted"
        | "rate_limit"
        | "authentication"
        | "context_limit"
        | "transport"
        | "process_exit"
        | "invalid_events"
        | "unexpected_tool"
        | "invalid_result"
        | "missing_usage"
        | "output_limit";
    exitCode: number | null;
    eventTypes: string[];
    stderrBytes: number;
    elapsedMs?: number;
};
export class CodexModelFailure extends Error {
    constructor(readonly diagnostic: CodexDiagnostic) {
        super(`Model request failed (${diagnostic.reason})`);
    }
}
/** Only bounded, allowlisted metadata leaves the adapter; raw stderr/events can contain credentials or private content. */
export function parseCodexCompletion(text: string, exitCode: number, stderr: { tail: string; bytes: number }) {
    const diagnostic: CodexDiagnostic = {
        reason: "invalid_events",
        exitCode,
        eventTypes: [],
        stderrBytes: stderr.bytes,
    };
    type Event = {
        type: string;
        item?: { type?: string; text?: string };
        usage?: { input_tokens: number; output_tokens: number };
    };
    let events: Event[];
    try {
        events = text
            .split("\n")
            .filter(Boolean)
            .map((line) => {
                const event = JSON.parse(line);
                if (!event || typeof event !== "object" || typeof event.type !== "string") {
                    throw new Error("Invalid event");
                }
                return event as Event;
            });
    } catch {
        throw new CodexModelFailure(diagnostic);
    }
    const allowed = new Set([
        "thread.started",
        "turn.started",
        "item.started",
        "item.updated",
        "item.completed",
        "turn.completed",
        "turn.failed",
        "error",
    ]);
    diagnostic.eventTypes = [...new Set(events.map((event) => String(event.type)).filter((type) => allowed.has(type)))];
    if (exitCode !== 0) {
        const errors = events.filter(
            (event) => event.type === "error" || event.type === "turn.failed" || event.item?.type === "error",
        );
        const description = `${JSON.stringify(errors)}\n${stderr.tail}`;
        diagnostic.reason = /rate.?limit|too many requests|usage limit|quota exceeded|429/iu.test(description)
            ? "rate_limit"
            : /unauthorized|authentication|invalid.*api.?key|401/iu.test(description)
              ? "authentication"
              : /context.{0,30}(?:length|window|limit)|maximum.{0,15}tokens/iu.test(description)
                ? "context_limit"
                : /connect|network|timed? ?out|stream disconnected|502|503/iu.test(description)
                  ? "transport"
                  : "process_exit";
        throw new CodexModelFailure(diagnostic);
    }
    if (
        events.some((event) => event.item?.type && !["agent_message", "reasoning", "error"].includes(event.item.type))
    ) {
        throw new CodexModelFailure({ ...diagnostic, reason: "unexpected_tool" });
    }
    const response = events
        .filter((event) => event.type === "item.completed" && event.item?.type === "agent_message")
        .at(-1)?.item?.text;
    let value: Record<string, unknown>;
    try {
        value = JSON.parse(response ?? "null");
    } catch {
        throw new CodexModelFailure({ ...diagnostic, reason: "invalid_result" });
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new CodexModelFailure({ ...diagnostic, reason: "invalid_result" });
    }
    const usage = events.find((event) => event.type === "turn.completed")?.usage;
    if (
        !usage ||
        [usage.input_tokens, usage.output_tokens].some((count) => !Number.isSafeInteger(count) || count < 0)
    ) {
        throw new CodexModelFailure({ ...diagnostic, reason: "missing_usage" });
    }
    return { value, usage: { input: usage.input_tokens as number, output: usage.output_tokens as number } };
}
export async function collectCodexStderr(stream: ReadableStream<Uint8Array>) {
    const reader = stream.getReader();
    let bytes = 0,
        tail = "";
    try {
        for (;;) {
            const part = await reader.read();
            if (part.done) {
                break;
            }
            bytes += part.value.byteLength;
            tail = `${tail}${Buffer.from(part.value).toString("utf8")}`.slice(-8192);
        }
    } finally {
        reader.releaseLock();
    }
    return { bytes, tail };
}

import { z } from "@bernouy/ulvia-sdk";
import { CURRENT_SESSION_VERSION } from "@earendil-works/pi-coding-agent";
import type { FileEntry, SessionManager } from "@earendil-works/pi-coding-agent";
import type { PrivateRecords } from "../../../stores/private";
const usage = z.strictObject({ input: z.int().nonnegative(), output: z.int().nonnegative() });
const action = z.strictObject({
    toolId: z.string().min(1),
    name: z.enum(["javascript", "finish_task"]),
    code: z.string(),
    text: z.string(),
    outcome: z.enum(["completed", "blocked", "needs_input"]),
    executionId: z.string(),
    timestamp: z.number(),
    result: z.string().nullable(),
});
const schema = z.strictObject({
    format: z.literal("ulvia-pi-session/v1"),
    revision: z.int().min(1),
    pin: z.string(),
    runId: z.string(),
    sequence: z.int().nonnegative(),
    usage,
    entries: z.array(z.unknown()).max(8192),
    action: action.nullable(),
    pendingModel: z.strictObject({ id: z.string(), digest: z.string() }).nullable(),
    ready: z.strictObject({ digest: z.string(), messageJson: z.string() }).nullable(),
    summaries: z.array(z.strictObject({ digest: z.string(), messageJson: z.string() })).max(16),
    finished: z.boolean(),
});
export type PiState = z.infer<typeof schema>;
export type PiAction = NonNullable<PiState["action"]>;
export function parsePiState(value: unknown): PiState {
    const state = schema.parse(value);
    if (state.entries.length) {
        const header = state.entries[0] as FileEntry;
        if (header.type !== "session" || header.version !== CURRENT_SESSION_VERSION || header.cwd !== "/workspace") {
            throw new Error("Unsupported Pi session header");
        }
    }
    return state;
}
export function piStateWriter(
    records: PrivateRecords<PiState>,
    owner: string,
    id: string,
    state: PiState,
    persisted?: (state: Readonly<PiState>) => Promise<void>,
) {
    let tail = Promise.resolve();
    return () => {
        const work = tail.then(async () => {
            const previous = state.revision;
            const next = parsePiState({ ...structuredClone(state), revision: previous + 1 });
            if (!(await records.replace(owner, id, next.revision, previous, next))) {
                throw new Error("Pi session revision changed");
            }
            state.revision = next.revision;
            await persisted?.(next);
        });
        tail = work;
        return work;
    };
}

export function capturePiState(state: PiState, manager: SessionManager) {
    state.entries = structuredClone([manager.getHeader()!, ...manager.getEntries()]);
    state.summaries = state.summaries.filter((receipt) => {
        const message = JSON.parse(receipt.messageJson);
        const text = message.content
            .filter((part: { type: string }) => part.type === "text")
            .map((part: { text: string }) => part.text)
            .join("\n");
        return !state.entries.some((entry) => {
            const value = entry as { type: string; summary?: string; timestamp?: string };
            return (
                value.type === "compaction" &&
                Date.parse(value.timestamp!) >= message.timestamp &&
                !!text &&
                value.summary?.includes(text)
            );
        });
    });
    if (
        state.ready &&
        state.entries.some((entry) => {
            const value = entry as {
                type: string;
                message?: { role: string; timestamp?: number; content?: unknown };
            };
            const ready = JSON.parse(state.ready!.messageJson);
            return (
                value.type === "message" &&
                value.message?.role === "assistant" &&
                value.message.timestamp === ready.timestamp &&
                JSON.stringify(value.message.content) === JSON.stringify(ready.content)
            );
        })
    ) {
        state.ready = null;
    }
}

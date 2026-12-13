import type { PiState } from "./pi/state";
/** Host-generated tool IDs bind an applied SDK result to its exact inference UUID. */
export function consumedPiInferences(state: Readonly<PiState>) {
    const calls = new Set<string>(),
        results = new Set<string>();
    const decode = (value: unknown) => {
        if (typeof value !== "string") {
            return null;
        }
        const match = /^pi_([a-f0-9]{32})$/u.exec(value);
        if (!match) {
            return null;
        }
        const value32 = match[1]!;
        return `${value32.slice(0, 8)}-${value32.slice(8, 12)}-${value32.slice(12, 16)}-${value32.slice(16, 20)}-${value32.slice(20)}`;
    };
    for (const raw of state.entries) {
        const entry = raw as {
            type?: string;
            message?: { role?: string; toolCallId?: string; content?: { type: string; id?: string }[] };
        };
        if (entry.type !== "message" || !entry.message) {
            continue;
        }
        if (entry.message.role === "assistant") {
            for (const item of entry.message.content ?? []) {
                const id = item.type === "toolCall" ? decode(item.id) : null;
                if (id) {
                    calls.add(id);
                }
            }
        }
        const id = entry.message.role === "toolResult" ? decode(entry.message.toolCallId) : null;
        if (
            id &&
            calls.has(id) &&
            id !== state.pendingModel?.id &&
            !(state.action?.result === null && decode(state.action.toolId) === id)
        ) {
            results.add(id);
        }
    }
    return [...results];
}
/** Each committed snapshot retires at most four applied receipts. Pending/unknown effects are never inferred. */
export function piReceiptRetention(compact: (id: string) => Promise<void>) {
    const completed = new Set<string>();
    return async (state: Readonly<PiState>) => {
        const consumed = consumedPiInferences(state);
        const live = new Set(consumed);
        for (const id of completed) {
            if (!live.has(id)) {
                completed.delete(id);
            }
        }
        let count = 0;
        // A short new turn must retire its own recent results even when a restored
        // journal contains hundreds of already compacted historical receipts.
        for (const id of consumed.toReversed()) {
            if (completed.has(id)) {
                continue;
            }
            await compact(id);
            completed.add(id);
            if (++count === 4) {
                break;
            }
        }
    };
}

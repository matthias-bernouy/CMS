import { expect, test } from "bun:test";
import {
    consumedPiInferences,
    piReceiptRetention,
} from "../../../src/runtime/instances/composition/execution/agent/engines/piRetention";
import { harness } from "../pi/harness";
test("Pi retires only paired applied inference IDs, in bounded batches, while pending and unmatched results remain live", async () => {
    const { state } = harness([]),
        ids = Array.from({ length: 10 }, () => crypto.randomUUID());
    const tool = (id: string) => `pi_${id.replaceAll("-", "")}`;
    for (const id of ids) {
        state.entries.push(
            { type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: tool(id) }] } },
            { type: "message", message: { role: "toolResult", toolCallId: tool(id) } },
        );
    }
    state.entries.push({ type: "message", message: { role: "toolResult", toolCallId: tool(crypto.randomUUID()) } });
    state.pendingModel = { id: ids[9]!, digest: "pending" };
    const compacted: string[] = [];
    const retain = piReceiptRetention(async (id) => {
        compacted.push(id);
    });
    expect(consumedPiInferences(state)).toEqual(ids.slice(0, 9));
    await retain(state);
    expect(compacted).toHaveLength(4);
    expect(compacted).toEqual(ids.slice(5, 9).reverse());
    await retain(state);
    expect(compacted).toHaveLength(8);
    await retain(state);
    expect(compacted).toHaveLength(9);
    await retain(state);
    expect(compacted).toHaveLength(9);
    state.pendingModel = null;
    await retain(state);
    expect(compacted).toEqual([...ids.slice(0, 9).reverse(), ids[9]!]);
});
test("failed receipt compaction retries without losing the committed journal", async () => {
    const { state } = harness([]),
        id = crypto.randomUUID(),
        toolId = `pi_${id.replaceAll("-", "")}`;
    state.entries.push(
        { type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: toolId }] } },
        { type: "message", message: { role: "toolResult", toolCallId: toolId } },
    );
    let attempts = 0;
    const retain = piReceiptRetention(async () => {
        if (++attempts === 1) {
            throw new Error("Unavailable");
        }
    });
    await expect(retain(state)).rejects.toThrow();
    await retain(state);
    await retain(state);
    expect(attempts).toBe(2);
    expect(consumedPiInferences(state)).toEqual([id]);
});

import { expect, test } from "bun:test";
import {
    compactEvidence,
    executionEvidence,
    conversationEvidence,
} from "../../../src/runtime/instances/composition/execution/agent/state/context";
test("escaped large output is bounded after encoding without changing whether the operation executed", () => {
    const result = executionEvidence({ output: '\\"\n'.repeat(30000), error: null }, "execution:1");
    expect(result.length).toBeLessThanOrEqual(40000);
    expect(JSON.parse(result)).toMatchObject({ excerpt: true, executionId: "execution:1", error: null });
    const projected = compactEvidence(
        [{ executionId: "execution:1", code: "read()".repeat(2000), output: result }],
        64000,
        true,
    );
    expect(JSON.stringify(projected).length).toBeLessThanOrEqual(64000);
    expect(projected[0]).toHaveProperty("executionId", "execution:1");
});
test("earlier transcript excerpts cannot crowd out the current request or the durable evidence window", () => {
    const messages = Array.from({ length: 11 }, () => ({ role: "assistant", text: "Previous answer ".repeat(900) }));
    const request = "Current authorized request ".repeat(250);
    messages.push({ role: "user", text: request });
    const retained = conversationEvidence(messages);
    expect(retained.length).toBeLessThanOrEqual(20000);
    expect(JSON.parse(retained).at(-1)).toEqual({ role: "user", text: request });
    expect(messages[0]!.text.length).toBeGreaterThan(1200);
});

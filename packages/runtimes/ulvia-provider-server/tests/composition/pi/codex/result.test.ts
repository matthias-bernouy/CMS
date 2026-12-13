import { expect, test } from "bun:test";
import {
    parseCodexCompletion,
    collectCodexStderr,
    CodexModelFailure,
} from "../../../../src/runtime/instances/composition/execution/inference/codexResult";
test("adapter diagnostics classify failures without retaining private stderr or model output", () => {
    const privateText = "PRIVATE-KEY-AND-PROMPT";
    try {
        parseCodexCompletion(JSON.stringify({ type: "error", message: `429 rate limit exceeded ${privateText}` }), 1, {
            tail: privateText,
            bytes: 42,
        });
        throw new Error("Expected adapter failure");
    } catch (error) {
        expect(error).toBeInstanceOf(CodexModelFailure);
        expect((error as CodexModelFailure).diagnostic).toEqual({
            reason: "rate_limit",
            exitCode: 1,
            eventTypes: ["error"],
            stderrBytes: 42,
        });
        expect(JSON.stringify(error)).not.toContain(privateText);
        expect(String(error)).not.toContain(privateText);
    }
});
test("complete structured output requires usage and rejects unexpected native tool events", () => {
    const response = { type: "item.completed", item: { type: "agent_message", text: '{"done":true}' } };
    const usage = { type: "turn.completed", usage: { input_tokens: 17, output_tokens: 4 } };
    const text = [response, usage].map(JSON.stringify).join("\n");
    expect(parseCodexCompletion(text, 0, { tail: "", bytes: 0 })).toEqual({
        value: { done: true },
        usage: { input: 17, output: 4 },
    });
    expect(() => parseCodexCompletion(JSON.stringify(response), 0, { tail: "", bytes: 0 })).toThrow("missing_usage");
    expect(() =>
        parseCodexCompletion(
            `${text}\n${JSON.stringify({ type: "item.completed", item: { type: "command_execution" } })}`,
            0,
            { tail: "", bytes: 0 },
        ),
    ).toThrow("unexpected_tool");
});
test("stderr drains fully while its retained diagnostic tail remains bounded", async () => {
    const result = await collectCodexStderr(
        new ReadableStream({
            start(controller) {
                for (let i = 0; i < 30; i++) {
                    controller.enqueue(new TextEncoder().encode("x".repeat(4096)));
                }
                controller.close();
            },
        }),
    );
    expect(result.bytes).toBe(30 * 4096);
    expect(result.tail.length).toBe(8192);
});

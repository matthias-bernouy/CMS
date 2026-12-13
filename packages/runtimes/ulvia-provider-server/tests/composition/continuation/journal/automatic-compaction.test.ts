import { expect, test } from "bun:test";
import { runTask, newTaskCheckpoint } from "@bernouy/agent-runtime";
import { piAgentPorts } from "../../../../src/runtime/instances/composition/execution/agent/engines/pi/ports";
import { compactEvidence } from "../../../../src/runtime/instances/composition/execution/agent/state/context";
import { harness } from "../../pi/harness";

test("the real SDK refreshes summaries when transport usage stays below its retained context size", async () => {
    const h = harness([
        ...Array.from({ length: 30 }, (_, index) => ({ name: "javascript", code: `verifyPage(${index})` })),
        { name: "finish_task", text: "Six Pages completed; optional interaction tool unavailable." },
    ]);
    h.tokens(18000);
    h.options.base.compact = async (observations, maximum) => compactEvidence(observations, maximum, true);
    h.options.base.execute = async (id, code) => {
        h.executions.push(`${id}:${code}`);
        return {
            output: `Confirmed receipt ${code}: ${"Verified Page identity and revision. ".repeat(450)}`,
            uncertain: false,
        };
    };
    const ports = await piAgentPorts(h.options);
    try {
        const result = await runTask(
            newTaskCheckpoint(true),
            {
                maxSteps: null,
                maxTokens: null,
                maxContextChars: 96000,
                maxCodeChars: 16384,
                maxOutputChars: 60000,
                maxResponseChars: 12000,
            },
            { ...ports, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
        const summaries = h.requests.filter((request) =>
            request.prompt.includes("This is a context summarization request."),
        );
        const actions = h.requests.filter((request) => !summaries.includes(request));
        const edits = h.state.entries.filter((entry) => (entry as { type: string }).type === "context_edit");
        expect(result.status).toBe("completed");
        expect(h.executions).toHaveLength(30);
        expect(new Set(h.executions).size).toBe(30);
        expect(actions).toHaveLength(31);
        expect(summaries.length).toBeGreaterThan(0);
        expect(summaries.length).toBeLessThanOrEqual(3);
        expect(edits.length).toBeGreaterThan(0);
        expect(h.requests.every((request) => request.prompt.length <= 128000)).toBe(true);
        expect(h.requests.every((request) => request.prompt.includes(h.record.conversation.messages[0]!.text))).toBe(
            true,
        );
        // Account the exact mocked provider usage, not the SDK's raw size estimate.
        expect(result.usage.input).toBe(31 * 18000 + summaries.length * 100 + 3);
        expect(result.usage.output).toBe(31 * 20 + summaries.length * 40 + 2);
        expect(
            h.state.entries.some((raw) => {
                const entry = raw as { type: string; message?: { role: string; content?: unknown } };
                return (
                    entry.type === "message" &&
                    entry.message?.role === "toolResult" &&
                    JSON.stringify(entry.message.content).includes("Confirmed receipt verifyPage(0)")
                );
            }),
        ).toBe(true);
    } finally {
        await ports.close();
    }
});

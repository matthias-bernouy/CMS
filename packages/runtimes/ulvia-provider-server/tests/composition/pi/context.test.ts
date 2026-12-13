import { expect, test } from "bun:test";
import { runTask, newTaskCheckpoint } from "@bernouy/agent-runtime";
import { piAgentPorts } from "../../../src/runtime/instances/composition/execution/agent/engines/pi/ports";
import { compactEvidence } from "../../../src/runtime/instances/composition/execution/agent/state/context";
import { harness } from "./harness";
test("thirty execution steps retain useful context without compacting at every action", async () => {
    const h = harness([
        ...Array.from({ length: 30 }, (_, index) => ({ name: "javascript", code: `verifyPage(${index})` })),
        { name: "finish_task", text: "All six pages saved and independently verified." },
    ]);
    h.options.base.compact = async (observations, maximum) => compactEvidence(observations, maximum, true);
    let executions = 0;
    h.options.base.execute = async () => ({
        output: `Verified resource ${++executions}. ${"Saved task notes and page schema. ".repeat(160)}`,
        uncertain: false,
    });
    const poll = h.options.calls.poll;
    h.options.calls.poll = async (contract, capability, input) => {
        const result = await poll(contract, capability, input);
        const prompt = h.requests.find((item) => item.requestId === (input as { requestId: string }).requestId)!.prompt;
        return { ...result, usage: { input: Math.ceil(prompt.length / 4) + 40000, output: 100 } };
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
        expect(result.status).toBe("completed");
        expect(executions).toBe(30);
        const compactions = h.state.entries.filter((entry) => (entry as { type: string }).type === "compaction");
        console.info(
            JSON.stringify({
                executionSteps: executions,
                compactions: compactions.length,
                modelRequests: h.requests.length,
                maximumPromptChars: Math.max(...h.requests.map((request) => request.prompt.length)),
            }),
        );
        expect(compactions.length).toBeGreaterThan(0);
        expect(compactions.length).toBeLessThanOrEqual(6);
        expect(h.requests.every((request) => request.prompt.length <= 128000)).toBe(true);
    } finally {
        await ports.close();
    }
});

test("transcript projection bounds long journals and preserves the current task and recent errors", async () => {
    const { normalizeContext } = await import("@earendil-works/pi-ai/utils/transcript");
    const { renderPiTranscript } = await import(
        "../../../src/runtime/instances/composition/execution/agent/engines/pi/transcript"
    );
    const context = normalizeContext({
        systemPrompt: "Trusted current instructions",
        messages: [
            ...Array.from({ length: 1000 }, (_, index) => ({
                role: "user" as const,
                content: `Historical observation ${index}: ${"x".repeat(500)}`,
                timestamp: index,
            })),
            { role: "user", content: "CURRENT: implement and verify ALL SIX PAGES", timestamp: 1001 },
            {
                role: "toolResult",
                toolCallId: "tool-recent",
                toolName: "javascript",
                content: [
                    {
                        type: "text",
                        text: JSON.stringify({
                            output: "Last confirmed draft: id page-3 revision 4",
                            error: "Capture unavailable",
                        }),
                    },
                ],
                isError: false,
                timestamp: 1002,
            },
        ],
    });
    const rendered = renderPiTranscript(context, 12000);
    expect(rendered.length).toBeLessThan(12000);
    expect(rendered).toContain("ALL SIX PAGES");
    expect(rendered).toContain("page-3 revision 4");
    expect(rendered).toContain("Capture unavailable");
    expect(rendered).toContain("earlier messages retained");
    expect(context.messages).toHaveLength(1003);
});

test("Pi synthetic compaction requests remain bounded when the actual task is protected by the host prefix", async () => {
    const { normalizeContext } = await import("@earendil-works/pi-ai/utils/transcript");
    const { renderPiTranscript } = await import(
        "../../../src/runtime/instances/composition/execution/agent/engines/pi/transcript"
    );
    const text = `Summarize this retained history: ${"confirmed receipt page-3 revision 4\n".repeat(20000)}`;
    const context = normalizeContext({
        systemPrompt: "Trusted compaction instructions",
        messages: [{ role: "user", content: text, timestamp: 1 }],
    });
    const rendered = renderPiTranscript(context, 84000, false);
    expect(rendered.length).toBeLessThanOrEqual(84000);
    expect(rendered).toContain("retained evidence excerpt");
    expect(rendered).toContain("page-3 revision 4");
    expect(context.messages.at(-1)?.content).toBe(text);
});

test("the real SDK summarizes a large tool result and continues with the exact current task", async () => {
    const h = harness([
        { name: "javascript", code: "readLargeSource()" },
        { name: "finish_task", text: "Saved result independently verified." },
    ]);
    h.tokens(60000);
    h.options.base.compact = async (observations, maximum) => compactEvidence(observations, maximum, true);
    h.options.client.images = () => [{ id: "current-viewport", label: "Current Page viewport" }];
    const invoke = h.options.calls.invoke;
    h.options.calls.invoke = async (contract, capability, input) => {
        const request = input as { prompt: string; imageIds?: string[] };
        expect(request.imageIds).toEqual(
            request.prompt.includes("This is a context summarization request.") ? undefined : ["current-viewport"],
        );
        return invoke(contract, capability, input);
    };
    h.options.base.execute = async () => ({ output: "Verified source receipt. ".repeat(9000), uncertain: false });
    const ports = await piAgentPorts(h.options);
    try {
        const result = await runTask(
            newTaskCheckpoint(true),
            {
                maxSteps: null,
                maxTokens: null,
                maxContextChars: 96000,
                maxCodeChars: 16384,
                maxOutputChars: 300000,
                maxResponseChars: 12000,
            },
            { ...ports, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
        expect(result.status).toBe("completed");
        expect(h.requests.some((request) => request.prompt.includes("This is a context summarization request."))).toBe(
            true,
        );
        expect(h.requests.every((request) => request.prompt.length <= 128000)).toBe(true);
        expect(h.requests.every((request) => request.prompt.includes(h.record.conversation.messages[0]!.text))).toBe(
            true,
        );
        expect(h.executions).toHaveLength(0);
    } finally {
        await ports.close();
    }
});

test("rolling a large Pi journal preserves the exact active SDK projection and settings", async () => {
    const { SessionManager } = await import("@earendil-works/pi-coding-agent");
    const { retainedPiEntries } = await import(
        "../../../src/runtime/instances/composition/execution/agent/engines/piProjection"
    );
    const manager = SessionManager.inMemory("/workspace");
    manager.appendModelChange("ulvia", "managed");
    manager.appendThinkingLevelChange("medium");
    for (let i = 0; i < 10000; i++) {
        manager.appendMessage({ role: "user", content: `Historical observation ${i}`, timestamp: i });
    }
    const first = manager.appendMessage({
        role: "user",
        content: "Keep the verified draft and workspace",
        timestamp: 10001,
    });
    manager.appendCompaction("Durable verified summary of previous work", first, 80000);
    manager.appendMessage({ role: "user", content: "Continue this authorized task", timestamp: 10002 });
    const before = manager.buildSessionContext();
    const kept = retainedPiEntries([manager.getHeader()!, ...manager.getEntries()]);
    const reopened = SessionManager.inMemory("/workspace", undefined, kept);
    expect(reopened.buildSessionContext()).toEqual(before);
    expect(kept.length).toBeLessThan(10);
    expect(manager.getEntries().length).toBeGreaterThan(10000);
});

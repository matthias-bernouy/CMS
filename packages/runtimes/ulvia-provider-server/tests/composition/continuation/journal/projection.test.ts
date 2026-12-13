import { expect, test } from "bun:test";
import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";
import type { AssistantMessage, UserMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import { renderPiTranscript } from "../../../../src/runtime/instances/composition/execution/agent/engines/pi/transcript";

const assistant = (id: string, code: string): AssistantMessage => ({
    role: "assistant",
    api: "ulvia-managed",
    provider: "fixture",
    model: "fixture",
    timestamp: 1,
    content: [{ type: "toolCall", id, name: "javascript", arguments: { code } }],
    stopReason: "toolUse",
    usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
});
const result = (id: string, text: string): ToolResultMessage => ({
    role: "toolResult",
    toolCallId: id,
    toolName: "javascript",
    timestamp: 1,
    content: [{ type: "text", text }],
    isError: false,
});

test("long filesystem inspection sequences retain the SDK summary and recent SDK exchanges instead of only the final exchange", () => {
    const summary = "SDK working summary: keep six Page IDs; never replay a confirmed mutation.";
    const messages: (AssistantMessage | UserMessage | ToolResultMessage)[] = [
        { role: "user", content: `Compacted summary: ${summary}`, timestamp: 1 },
        assistant("schema", "await ulvia.describe('example/tools', 'publish')"),
        result("schema", "EXACT_SCHEMA: preparationId and expectedDigest are required."),
        assistant("saved", "await ulvia.call('example/tools', 'save', {})"),
        result("saved", "CONFIRMED: page-X revision 12; inspect current resources before a new write."),
    ];
    for (let i = 0; i < 1000; i++) {
        messages.push(
            assistant(`fs-${i}`, "await fs.readFile('/workspace/task.json')"),
            result(`fs-${i}`, `Filesystem inspection ${i}: ${"unchanged working notes ".repeat(60)}`),
        );
    }
    const context = normalizeContext({ systemPrompt: "Trusted instructions", messages });
    const before = JSON.stringify(context);
    const rendered = renderPiTranscript(context, 84000, false, summary);
    expect(rendered.length).toBeLessThanOrEqual(84000);
    expect(rendered).toContain(summary);
    expect(rendered).toContain("EXACT_SCHEMA: preparationId and expectedDigest");
    expect(rendered).toContain("CONFIRMED: page-X revision 12");
    expect(rendered).toContain("Filesystem inspection 999");
    expect(rendered).toContain("earlier messages retained");
    expect(JSON.stringify(context)).toBe(before);
    expect(renderPiTranscript(context, 12000, false, summary).length).toBeLessThanOrEqual(12000);
});

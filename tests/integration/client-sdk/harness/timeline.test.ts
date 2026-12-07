import { expect, test } from "bun:test";
import { summarizeTimeline } from "../../../../infra/client-agent/runner/timeline";
import { readPlan } from "../../../../infra/client-agent/runner/plan";
test("parallel tool calls count as one execution wave and wait intervals are not double counted", () => {
    const observation = (atMs: number, type: string, id: string) => ({ atMs, type, id, itemType: "mcp_tool_call" });
    const result = summarizeTimeline(
        [
            observation(10, "item.started", "a"),
            observation(12, "item.started", "b"),
            observation(20, "item.completed", "a"),
            observation(30, "item.completed", "b"),
            observation(50, "item.started", "c"),
            observation(70, "item.completed", "c"),
        ],
        100,
    );
    expect(result).toMatchObject({
        toolCalls: 3,
        toolWaves: 2,
        maxConcurrentTools: 2,
        toolWaitMs: 40,
        outsideToolWaitMs: 60,
        inferenceRequests: null,
        unfinishedTools: 0,
    });
});
test("interrupted tools remain visible and unknown completions cannot create negative durations", () => {
    expect(
        summarizeTimeline(
            [
                { atMs: 1, type: "item.completed", id: "unknown", itemType: "mcp_tool_call" },
                { atMs: 10, type: "item.started", id: "pending", itemType: "mcp_tool_call" },
            ],
            30,
        ),
    ).toMatchObject({ toolCalls: 1, toolWaves: 1, toolWaitMs: 20, unfinishedTools: 1 });
});
test("larger workflow tool budgets are explicit and bounded before model use", () => {
    expect(readPlan(["--missions=files-audit,conditional", "--command-limit=350"]).commandLimit).toBe(350);
    expect(readPlan([]).missions).toHaveLength(10);
    for (const value of ["0", "351", "NaN", "1.5"]) {
        expect(() => readPlan([`--command-limit=${value}`])).toThrow();
    }
});

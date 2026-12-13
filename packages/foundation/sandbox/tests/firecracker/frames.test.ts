import { expect, test } from "bun:test";
import { executionOutputBytes, unscopedFrameReply } from "../../src/firecracker/frames";
test("missing imported-module context refuses the SDK before dispatch without accepting its authority", () => {
    expect(unscopedFrameReply({ type: "log", text: "untrusted" }, "current")).toEqual({ kind: "omit-log" });
    const result = unscopedFrameReply({ type: "call", id: 3, method: "call", args: [] }, "current");
    expect(result.kind).toBe("refused");
    if (result.kind !== "refused") {
        throw Error("Expected refusal");
    }
    expect(result.reply.id).toBe(3);
    expect(result.reply.error).toContain("before dispatch");
    expect(result.reply.error).toContain("module top level");
});
test("foreign, malformed and unscoped completion frames still retire the channel", () => {
    for (const frame of [
        { type: "call", id: 1, executionId: "old" },
        { type: "log", executionId: "foreign" },
        { type: "done" },
        { type: "call", id: -1 },
        { type: "call", id: 1.2 },
        { type: "call", id: "3" },
    ]) {
        expect(unscopedFrameReply(frame, "current")).toEqual({ kind: "retired" });
    }
    expect(unscopedFrameReply({ type: "call", id: 1, executionId: "current" }, "current")).toEqual({ kind: "current" });
});

test("streamed RPC does not consume retained-log memory, while frame and log bounds remain enforced", () => {
    let size = 0;
    for (let i = 0; i < 100; i++) {
        size = executionOutputBytes({ type: "call", id: i + 1, args: ["x".repeat(90000)] }, size);
    }
    expect(size).toBe(0);
    expect(() => executionOutputBytes({ type: "call", args: ["x".repeat(128 * 1024)] }, 0)).toThrow("frame byte limit");
    expect(() => executionOutputBytes({ type: "log", text: "x" }, 6 * 1024 * 1024)).toThrow("output byte ceiling");
    expect(executionOutputBytes({ type: "log", text: "bounded" }, 0)).toBeGreaterThan(0);
});

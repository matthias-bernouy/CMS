import { expect, test } from "bun:test";
import { fixture, context, finished } from "../fixture";

for (const uncertain of [false, true]) {
    test(`full activity previews still settle the run, preserve outcomes and release its lease (uncertain=${uncertain})`, async () => {
        let executions = 0,
            closed = 0,
            decisions = 0;
        const f = fixture(async (_record, _signal, event) => {
            // A large original result is bounded before accounting its UI projection.
            await event("large.result", "x".repeat(600 * 1024));
            for (let index = 0; index < 280; index++) {
                await event("tool.result", "\u0000".repeat(8192));
            }
            return {
                decide: async () => ({
                    decision:
                        ++decisions === 1
                            ? { kind: "execute", code: "changeOnce()", text: "Executing" }
                            : { kind: "finish", outcome: "completed", text: "Verified result" },
                    usage: { input: 1, output: 1 },
                }),
                execute: async () => {
                    executions++;
                    return { output: "Actual outcome", uncertain };
                },
                review: async () => ({ accepted: true, reason: "Verified", usage: { input: 1, output: 1 } }),
                close: async () => {
                    closed++;
                },
            };
        });
        const id = crypto.randomUUID();
        await f.agent.create(context, { id, title: "Bounded previews" });
        await f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "Execute once" });
        const result = await finished(f, id),
            run = result.conversation.runs.at(-1)!;
        expect(run.state).toBe("succeeded");
        expect(run.events.filter((e) => e.type === "activity.preview-limit")).toHaveLength(1);
        expect(run.events.find((e) => e.type === "activity.preview-limit")?.text).toContain("Executing");
        expect(run.events.at(-1)?.type).toBe("run.finished");
        expect(run.events.length).toBeLessThanOrEqual(256);
        expect(new TextEncoder().encode(JSON.stringify(result.conversation)).byteLength).toBeLessThan(512 * 1024);
        expect(result.conversation.messages.at(-1)?.role).toBe("assistant");
        expect(result.lease).toBeNull();
        expect(executions).toBe(1);
        expect(closed).toBe(1);
        await f.agent.stop();
    });
}

test("activity count saturation preserves an inspected completion without an acknowledgement", async () => {
    const f = fixture(async (_record, _signal, event) => {
        for (let index = 0; index < 280; index++) {
            await event("tiny.result", "ok");
        }
        return {
            decide: async (checkpoint) => ({
                decision:
                    checkpoint.steps === 1
                        ? { kind: "execute", code: "changeOnce()", text: "Executing" }
                        : { kind: "finish", outcome: "completed", text: "Current resource independently inspected" },
                usage: { input: 1, output: 1 },
            }),
            execute: async () => ({ output: "Inspect the actual result", uncertain: true }),
            review: async () => ({ accepted: true, reason: "Inspected", usage: { input: 1, output: 1 } }),
            close: async () => {},
        };
    });
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Count limit" });
    const run = await f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "Start" });
    const record = await finished(f, id);
    expect(record.conversation.runs[0]?.events.length).toBeLessThanOrEqual(256);
    expect(record.conversation.runs[0]?.state).toBe("succeeded");
    expect(record.conversation.runs[0]?.events.some((event) => event.type === "uncertainty.acknowledged")).toBe(false);
    expect(record.lease).toBeNull();
    await f.agent.stop();
});

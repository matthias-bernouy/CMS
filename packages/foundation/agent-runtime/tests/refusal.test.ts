import { expect, test } from "bun:test";
import { TaskRequestNotStarted, runTask, newTaskCheckpoint } from "@bernouy/agent-runtime";
import { fixture, limits } from "./fixture";
test("a certified pre-dispatch model refusal does not invent uncertain billing", async () => {
    const f = fixture();
    f.ports.decide = async () => {
        throw new TaskRequestNotStarted("Queue admission refused");
    };
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow(
        "admission refused",
    );
    expect(f.persisted().status).toBe("paused");
    expect(f.persisted().pending).toBeNull();
    expect(f.persisted().usageUncertain).toBe(false);
    expect(f.persisted().usage).toEqual({ input: 0, output: 0 });
});
test("a certified pre-dispatch execution refusal preserves charged decisions without an unknown effect", async () => {
    const f = fixture([{ kind: "execute", code: "action()", text: "" }]);
    f.ports.execute = async () => {
        throw new TaskRequestNotStarted("Worker not authorized");
    };
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow(
        "not authorized",
    );
    expect(f.persisted().status).toBe("paused");
    expect(f.persisted().pending).toBeNull();
    expect(f.persisted().usageUncertain).toBe(false);
    expect(f.persisted().usage).toEqual({ input: 10, output: 1 });
});

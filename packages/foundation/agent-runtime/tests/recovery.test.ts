import { expect, test } from "bun:test";
import { runTask, newTaskCheckpoint, recoverTaskCheckpoint } from "../src/exports/index";
import { completed, fixture, limits } from "./fixture";
test("resumption retains step IDs and token charges without repeating completed code", async () => {
    const f = fixture([{ kind: "execute", code: "mutateOnce()", text: "" }, completed]);
    const paused = await runTask(
        newTaskCheckpoint(),
        { ...limits, maxSteps: 1 },
        f.ports,
        new AbortController().signal,
    );
    expect(paused.status).toBe("paused");
    expect(f.executions()).toBe(1);
    const resumed = await runTask(paused, limits, f.ports, new AbortController().signal);
    expect(resumed.status).toBe("completed");
    expect(resumed.steps).toBe(2);
    expect(resumed.usage).toEqual({ input: 30, output: 3 });
    expect(f.executions()).toBe(1);
});
test("a concurrent worker cannot cross the initial checkpoint CAS", async () => {
    const f = fixture();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let modelCalls = 0;
    f.ports.decide = async () => {
        modelCalls++;
        entered.resolve();
        await release.promise;
        return { decision: completed, usage: { input: 1, output: 1 } };
    };
    const first = runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal);
    await entered.promise;
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow();
    expect(modelCalls).toBe(1);
    release.resolve();
    expect((await first).status).toBe("completed");
});
test("authority revoked during intent persistence prevents inference without unknown billing", async () => {
    const f = fixture();
    let modelCalls = 0;
    const save = f.ports.save;
    f.ports.save = async (state, revision) => {
        await save(state, revision);
        if (state.pending?.kind === "model") {
            f.revoke();
        }
    };
    f.ports.decide = async () => {
        modelCalls++;
        return { decision: completed, usage: { input: 1, output: 1 } };
    };
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow(
        "revoked",
    );
    expect(modelCalls).toBe(0);
    expect(f.persisted().pending).toBe(null);
    expect(f.persisted().usageUncertain).toBe(false);
});
test("lost review response retains uncertain billing and cannot finish the task", async () => {
    const f = fixture();
    f.ports.review = async () => {
        throw new Error("review response lost");
    };
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow("lost");
    expect(f.persisted().result).toBeUndefined();
    expect(recoverTaskCheckpoint(f.persisted()).usageUncertain).toBe(true);
});
test("an unconfirmed execution is an observation and the next decision can inspect without replay", async () => {
    const f = fixture([
        { kind: "execute", code: "send()", text: "" },
        { kind: "execute", code: "inspect()", text: "" },
        completed,
    ]);
    const codes: string[] = [];
    f.ports.execute = async (_id, code) => {
        codes.push(code);
        return {
            output: code === "send()" ? "receipt unavailable" : "Saved resource read back",
            uncertain: code === "send()",
        };
    };
    const result = await runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal);
    expect(result.status).toBe("completed");
    expect(codes).toEqual(["send()", "inspect()"]);
    expect(JSON.parse((result.observations[0] as { output: string }).output).outcome).toBe("unconfirmed");
});
test("missing limits and oversized UTF-8 persisted context fail closed", async () => {
    const f = fixture();
    await expect(
        runTask(newTaskCheckpoint(), { maxSteps: 8 } as never, f.ports, new AbortController().signal),
    ).rejects.toThrow("Invalid");
    const state = newTaskCheckpoint();
    state.observations = Array.from({ length: 3 }, () => ({
        executionId: "proof",
        code: "read()",
        output: "😀".repeat(512 * 1024),
    }));
    expect(() => recoverTaskCheckpoint(state)).toThrow("byte limit");
});

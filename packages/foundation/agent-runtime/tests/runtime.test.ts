import { expect, test } from "bun:test";
import { runTask, newTaskCheckpoint, recoverTaskCheckpoint } from "../src/exports/index";
import type { TaskCheckpoint } from "../src/exports/index";
import { completed, fixture, limits } from "./fixture";
test("an acknowledgement rejected by review continues to execute without a user nudge", async () => {
    const f = fixture([
        { kind: "finish", outcome: "completed", text: "I will start now" },
        { kind: "execute", code: "await tool()", text: "Inspecting" },
        completed,
    ]);
    f.rejectFirst();
    const result = await runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal);
    expect(result.status).toBe("completed");
    expect(result.steps).toBe(3);
    expect(result.usage).toEqual({ input: 50, output: 5 });
    expect(f.executions()).toBe(1);
    expect(f.progress).toEqual(["Inspecting"]);
    expect(result.observations.some((item) => "review" in item)).toBe(true);
});
test("blocked and needs-input results retain their outcome instead of success", async () => {
    for (const outcome of ["blocked", "needs_input"] as const) {
        const f = fixture([{ kind: "finish", outcome, text: "Missing installed capability, confirmed by discovery" }]);
        expect((await runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).status).toBe(
            outcome,
        );
    }
});
test("revocation while a model is waiting prevents execution", async () => {
    const f = fixture();
    f.ports.decide = async () => {
        f.revoke();
        return { decision: { kind: "execute", code: "mutate()", text: "" }, usage: { input: 1, output: 1 } };
    };
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow(
        "revoked",
    );
    expect(f.executions()).toBe(0);
});
test("checkpoint CAS failure never dispatches code or retries persistence", async () => {
    const f = fixture();
    let saves = 0;
    f.ports.save = async () => {
        saves++;
        throw new Error("lease lost");
    };
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow(
        "lease lost",
    );
    expect(saves).toBe(1);
    expect(f.executions()).toBe(0);
});
test("execution death retains a paused pending receipt and cannot automatically replay", async () => {
    const f = fixture([{ kind: "execute", code: "mutate()", text: "" }]);
    f.ports.execute = async () => {
        throw new Error("worker lost");
    };
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow(
        "worker lost",
    );
    expect(f.persisted().status).toBe("paused");
    const recovered = recoverTaskCheckpoint(f.persisted());
    await expect(runTask(recovered, limits, f.ports, new AbortController().signal)).rejects.toThrow("unambiguous");
    expect(f.executions()).toBe(0);
});
test("unknown model usage fences resumption until explicit reconciliation", async () => {
    const f = fixture();
    f.ports.decide = async () => {
        throw new Error("model reply lost");
    };
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, new AbortController().signal)).rejects.toThrow("lost");
    const recovered = recoverTaskCheckpoint(f.persisted());
    expect(recovered.usageUncertain).toBe(true);
    expect(recovered.status).toBe("paused");
    await expect(runTask(recovered, limits, f.ports, new AbortController().signal)).rejects.toThrow("reconciled");
});
test("known token and step limits pause without another execution", async () => {
    const f = fixture([{ kind: "execute", code: "mutate()", text: "" }]);
    const result = await runTask(
        newTaskCheckpoint(),
        { ...limits, maxTokens: 10 },
        f.ports,
        new AbortController().signal,
    );
    expect(result.status).toBe("paused");
    expect(result.usage.input + result.usage.output).toBe(11);
    expect(f.executions()).toBe(0);
});
test("cancellation and malformed persisted state refuse before inference", async () => {
    const f = fixture();
    const controller = new AbortController();
    controller.abort();
    await expect(runTask(newTaskCheckpoint(), limits, f.ports, controller.signal)).rejects.toThrow();
    expect(() => recoverTaskCheckpoint({ ...newTaskCheckpoint(), revision: NaN })).toThrow("Invalid");
    expect(() =>
        recoverTaskCheckpoint({ ...newTaskCheckpoint(), observations: [{ review: 42 }] } as unknown as TaskCheckpoint),
    ).toThrow("Invalid");
    expect(f.executions()).toBe(0);
});

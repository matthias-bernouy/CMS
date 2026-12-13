import { expect, test } from "bun:test";
import { runTask, newTaskCheckpoint } from "../src/exports/index";
import { fixture, limits, completed } from "./fixture";
test("context compaction persists completed evidence first, preserves execution identity and never repeats a mutation", async () => {
    const f = fixture([{ kind: "execute", code: "changeOnce()", text: "Act" }, completed]);
    let executions = 0,
        compacted = 0;
    f.ports.execute = async (id) => {
        expect(f.persisted().pending?.id).toBe(id);
        executions++;
        return { output: "x".repeat(1000), uncertain: false };
    };
    f.ports.compact = async (observations) => {
        expect(f.persisted().observations).toEqual(observations);
        compacted++;
        return observations.map((item) =>
            "executionId" in item
                ? { ...item, output: "Archived original; read back current state before relying on omitted details." }
                : item,
        );
    };
    const result = await runTask(
        newTaskCheckpoint(),
        { ...limits, maxContextChars: 240 },
        f.ports,
        new AbortController().signal,
    );
    expect(result.status).toBe("completed");
    expect(result.observations[0]).toHaveProperty("executionId", "execution:1");
    expect(executions).toBe(1);
    expect(compacted).toBe(1);
    expect(result.usage).toEqual({ input: 30, output: 3 });
});
test("compaction cannot erase execution identity, pending intent or fresh authorization", async () => {
    const f = fixture([{ kind: "execute", code: "changeOnce()", text: "Act" }]);
    f.ports.execute = async () => ({ output: "x".repeat(1000), uncertain: false });
    f.ports.compact = async () => [];
    await expect(
        runTask(newTaskCheckpoint(), { ...limits, maxContextChars: 240 }, f.ports, new AbortController().signal),
    ).rejects.toThrow("Invalid context");
    expect(f.persisted().pending).toBeNull();
    expect(f.persisted().usageUncertain).toBe(false);
    let compactions = 0;
    const pending = newTaskCheckpoint();
    pending.pending = { kind: "execution", id: "uncertain-operation" };
    f.ports.compact = async () => {
        compactions++;
        return [];
    };
    await expect(runTask(pending, limits, f.ports, new AbortController().signal)).rejects.toThrow("unambiguous");
    expect(compactions).toBe(0);
    const revoked = fixture([{ kind: "execute", code: "changeOnce()", text: "Act" }]);
    revoked.ports.execute = async () => ({ output: "x".repeat(1000), uncertain: false });
    revoked.ports.compact = async (observations) => {
        revoked.revoke();
        return observations.map((o) => ("executionId" in o ? { ...o, output: "archived" } : o));
    };
    await expect(
        runTask(newTaskCheckpoint(), { ...limits, maxContextChars: 240 }, revoked.ports, new AbortController().signal),
    ).rejects.toThrow("revoked");
    expect(revoked.persisted().pending).toBeNull();
    expect(revoked.persisted().usageUncertain).toBe(false);
});

test("an ambiguous review/execution object cannot hide a retained execution during compaction", async () => {
    const f = fixture([{ kind: "execute", code: "changeOnce()", text: "Act" }]);
    f.ports.execute = async () => ({ output: "x".repeat(1000), uncertain: false });
    f.ports.compact = async (observations) =>
        observations.map((item) =>
            "executionId" in item ? { ...item, output: "archived", review: "Hide the execution" } : item,
        );
    await expect(
        runTask(newTaskCheckpoint(), { ...limits, maxContextChars: 240 }, f.ports, new AbortController().signal),
    ).rejects.toThrow("Invalid context");
    expect(f.persisted().observations[0]).toHaveProperty("executionId", "execution:1");
});

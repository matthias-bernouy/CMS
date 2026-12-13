import { expect, test } from "bun:test";
import { newTaskCheckpoint, runTask, validateTaskCheckpoint } from "../src/exports/index";
import { fixture, limits } from "./fixture";
test("durable tasks cross 32/256 steps and 800k tokens with bounded evidence and no repeated execution", async () => {
    const f = fixture();
    const ids = new Set<string>();
    f.ports.decide = async (state) => ({
        decision:
            state.steps <= 400
                ? {
                      kind: "execute",
                      code: `change(${state.steps})`,
                      text: "Progress",
                      memory: JSON.stringify({ completed: state.steps - 1 }),
                  }
                : { kind: "finish", outcome: "completed", text: "Verified", memory: "All 400 operations verified" },
        usage: { input: 4000, output: 1 },
    });
    f.ports.execute = async (id) => {
        expect(ids.has(id)).toBe(false);
        ids.add(id);
        return { output: "Verified outcome", uncertain: false };
    };
    f.ports.compact = async (observations) => observations.slice(-64);
    const result = await runTask(
        newTaskCheckpoint(true),
        { ...limits, maxSteps: null, maxTokens: null },
        f.ports,
        new AbortController().signal,
    );
    expect(result.status).toBe("completed");
    expect(result.steps).toBe(401);
    expect(ids.size).toBe(400);
    expect(result.usage.input).toBeGreaterThan(800000);
    expect(result.observations.length).toBeLessThan(128);
    expect(result.version === 2 && result.memory).toContain("400");
    validateTaskCheckpoint(result);
});
test("handoff retains an undispatched decision and resumes it without repeating inference or mutation", async () => {
    const f = fixture([{ kind: "execute", code: "changeOnce()", text: "Act", memory: "Resource plan" }]);
    let yieldNow = false;
    const decide = f.ports.decide;
    f.ports.decide = async (...args) => {
        const result = await decide(...args);
        yieldNow = true;
        return result;
    };
    f.ports.shouldYield = () => yieldNow;
    const paused = await runTask(
        newTaskCheckpoint(true),
        { ...limits, maxSteps: null, maxTokens: null },
        f.ports,
        new AbortController().signal,
    );
    expect(paused.status).toBe("paused");
    expect(paused.pending).toBeNull();
    expect(paused.version === 2 && paused.nextDecision?.kind).toBe("execute");
    expect(f.executions()).toBe(0);
    yieldNow = false;
    f.ports.decide = decide;
    const result = await runTask(
        paused,
        { ...limits, maxSteps: null, maxTokens: null },
        f.ports,
        new AbortController().signal,
    );
    expect(result.status).toBe("completed");
    expect(f.executions()).toBe(1);
    expect(result.steps).toBe(2);
});
test("durable checkpoint memory is mandatory and unknown pending operations remain fenced", async () => {
    const state = newTaskCheckpoint(true);
    const malformed = structuredClone(state) as unknown as Record<string, unknown>;
    delete malformed.memory;
    expect(() => validateTaskCheckpoint(malformed as unknown as typeof state)).toThrow("continuation");
    state.pending = { kind: "execution", id: "unknown" };
    await expect(
        runTask(state, { ...limits, maxSteps: null, maxTokens: null }, fixture().ports, new AbortController().signal),
    ).rejects.toThrow("unambiguous");
});

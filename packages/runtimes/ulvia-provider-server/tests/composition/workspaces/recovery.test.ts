import { expect, test } from "bun:test";
import type { AgentRecord } from "@bernouy/agents";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import { persistentAgentWorkspace } from "../../../src/runtime/instances/composition/execution/agent/workspace";
import { SystemCapabilityRefusal } from "../../../src/runtime/instances/composition/execution/agent/state/calls";
function fixture(mode: "failed" | "stale" | "lost" | "sequence" = "failed") {
    let view = {
        state: ["stale", "sequence"].includes(mode) ? "active" : "failed",
        incarnation: 1,
        revision: 9,
        failure: "EXECUTION_OUTCOME_REQUIRES_RECOVERY",
    };
    let allowed = true,
        starts = 0,
        polls = 0,
        recoveries = 0;
    const events: string[] = [],
        inputs: unknown[] = [];
    const record = {
        owner: "private-owner",
        conversation: { id: crypto.randomUUID() },
        checkpoint: newTaskCheckpoint(true),
    } as AgentRecord;
    const workspace = persistentAgentWorkspace({
        record,
        executions: new Map(),
        signal: AbortSignal.timeout(10000),
        claim: async () => {},
        uncertain: () => false,
        bridge: async () => null,
        authorize: async () => {
            if (!allowed) {
                throw new Error("Revoked");
            }
        },
        event: async (type) => {
            events.push(type);
        },
        invoke: async (_contract, capability, input) => {
            inputs.push({ capability, input });
            if (capability === "workspaces.get") {
                return structuredClone(view);
            }
            if (capability === "workspaces.recover") {
                recoveries++;
                expect(input).toMatchObject({
                    expectedIncarnation: 1,
                    expectedRevision: 9,
                    acknowledgeMemoryLoss: true,
                });
                view = { ...view, state: "active", incarnation: 2 };
                if (mode === "lost") {
                    throw new Error("Recovery response lost");
                }
                return structuredClone(view);
            }
            if (capability === "workspaces.executions.next-sequence") {
                if (mode === "sequence" && view.incarnation === 1) {
                    view.incarnation = 2;
                }
                return { incarnation: view.incarnation, nextSequence: 4 };
            }
            if (capability === "workspaces.executions.start-sequenced") {
                starts++;
                if (mode === "stale" && starts === 1) {
                    view.state = "failed";
                    throw new SystemCapabilityRefusal("ulvia/sandbox", capability, "STALE_TARGET");
                }
                expect(input).toMatchObject({ expectedIncarnation: 2, sequence: 4, code: "inspectSavedFiles()" });
                return {};
            }
            throw new Error("Unexpected invocation " + capability);
        },
        poll: async () => {
            polls++;
            return { output: "Files and CMS inspected", error: null };
        },
    });
    return {
        workspace,
        events,
        inputs,
        counts: () => ({ starts, polls, recoveries }),
        revoke: () => {
            allowed = false;
        },
    };
}
for (const mode of ["failed", "lost"] as const) {
    test(`failed compute recovers retained files and observes memory loss without replay (${mode})`, async () => {
        const f = fixture(mode);
        const reset = await f.workspace.execute(crypto.randomUUID(), "doNotReplayMutation()");
        expect(JSON.parse(String(reset.output))).toMatchObject({
            memoryLost: true,
            codeSubmitted: false,
            incarnation: 2,
        });
        expect(f.counts()).toEqual({ starts: 0, polls: 0, recoveries: 1 });
        expect(f.events).toEqual(["workspace.recovery.started", "workspace.recovered"]);
        expect(await f.workspace.execute(crypto.randomUUID(), "inspectSavedFiles()")).toMatchObject({
            output: "Files and CMS inspected",
        });
        expect(f.counts()).toEqual({ starts: 1, polls: 1, recoveries: 1 });
        expect(f.inputs.filter((x: any) => x.capability === "workspaces.create")).toHaveLength(0);
        f.workspace.close();
    });
}
test("a stale target is a not-started observation and the next proposal recovers instead of replaying", async () => {
    const f = fixture("stale");
    expect(
        JSON.parse(String((await f.workspace.execute(crypto.randomUUID(), "doNotReplayMutation()")).output)),
    ).toMatchObject({ codeSubmitted: false, code: "STALE_TARGET" });
    expect(f.counts()).toEqual({ starts: 1, polls: 0, recoveries: 0 });
    const recovered = await f.workspace.execute(crypto.randomUUID(), "anotherUndispatchedProposal()");
    expect(JSON.parse(String(recovered.output)).memoryLost).toBe(true);
    await f.workspace.execute(crypto.randomUUID(), "inspectSavedFiles()");
    expect(f.counts()).toEqual({ starts: 2, polls: 1, recoveries: 1 });
    f.workspace.close();
});
test("revoked authority refuses recovery before touching retained compute or submitting code", async () => {
    const f = fixture();
    f.revoke();
    await expect(f.workspace.execute(crypto.randomUUID(), "doNotReplayMutation()")).rejects.toThrow(
        "workspace is unavailable",
    );
    expect(f.counts()).toEqual({ starts: 0, polls: 0, recoveries: 0 });
    f.workspace.close();
});

test("an incarnation change before dispatch is observed and only a fresh proposal executes", async () => {
    const f = fixture("sequence");
    const changed = await f.workspace.execute(crypto.randomUUID(), "doNotReplayMutation()");
    expect(JSON.parse(String(changed.output))).toMatchObject({ codeSubmitted: false, code: "INCARNATION_CHANGED" });
    expect(f.counts()).toEqual({ starts: 0, polls: 0, recoveries: 0 });
    await f.workspace.execute(crypto.randomUUID(), "inspectSavedFiles()");
    expect(f.counts()).toEqual({ starts: 1, polls: 1, recoveries: 0 });
    f.workspace.close();
});

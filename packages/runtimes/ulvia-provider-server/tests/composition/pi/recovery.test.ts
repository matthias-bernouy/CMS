import { expect, test } from "bun:test";
import type { FileEntry } from "@earendil-works/pi-coding-agent";
import type { Job, JobStore } from "@bernouy/system-jobs";
import { harness } from "./harness";
import { reconcilePiInference } from "../../../src/runtime/instances/composition/execution/agent/engines/recovery";
function fixture() {
    const h = harness([]),
        pin = JSON.stringify(["installation", "release", "manifest"]);
    h.state.pin = pin;
    h.record.contextJson = JSON.stringify({ pin, context: { siteId: "site", invocation: { instanceId: "instance" } } });
    h.record.checkpoint!.pending = { kind: "model", id: "model:36" };
    h.record.checkpoint!.usageUncertain = true;
    h.state.pendingModel = { id: "exact-pi-request", digest: "digest" };
    let metered = 0,
        saved = 0;
    let job = { id: "exact-pi-request", kind: "llm.requests", state: "uncertain" } as Job;
    let approved = false;
    const options = {
        record: h.record,
        state: h.state,
        save: async () => {
            saved++;
        },
        instanceId: "instance",
        siteId: "site",
        jobs: {
            get: async (owner: string, id: string) => {
                expect(owner).toBe(JSON.stringify(["instance", "site", "installation"]));
                expect(id).toBe(h.state.pendingModel?.id);
                return job;
            },
        } as JobStore,
        meter: async () => {
            metered++;
            return approved
                ? {
                      input: 512000,
                      output: 32768,
                      note: "Operator-confirmed stopped local inference; conservative admission ceiling charged.",
                  }
                : null;
        },
    };
    return {
        h,
        options,
        counts: () => ({ metered, saved }),
        approve: () => {
            approved = true;
        },
        job: (value: Job) => {
            job = value;
        },
    };
}
test("uncertain inference stays fenced until trusted metering and stop evidence exists", async () => {
    const f = fixture();
    expect(await reconcilePiInference(f.options)).toBeNull();
    expect(f.h.state.pendingModel?.id).toBe("exact-pi-request");
    expect(f.counts()).toEqual({ metered: 1, saved: 0 });
    f.approve();
    const result = await reconcilePiInference(f.options);
    expect(result?.pending).toBeNull();
    expect(result?.usage).toEqual({ input: 512000, output: 32768 });
    expect(result?.usageUncertain).toBe(false);
    expect(f.h.state.pendingModel).toBeNull();
    expect(f.h.state.entries.at(-1)).toMatchObject({ type: "custom", customType: "ulvia.inference-retired/v1" });
    const repeated = await reconcilePiInference(f.options);
    expect(repeated).toEqual(result);
    expect(f.counts()).toEqual({ metered: 2, saved: 1 });
});
test("Pi recovery refuses pending CMS tools, live jobs, wrong job kinds and foreign scope", async () => {
    const f = fixture();
    f.approve();
    f.h.record.checkpoint!.pending = { kind: "execution", id: "execution:36" };
    expect(await reconcilePiInference(f.options)).toBeNull();
    f.h.record.checkpoint!.pending = { kind: "model", id: "model:36" };
    for (const job of [
        { state: "running", kind: "llm.requests" },
        { state: "uncertain", kind: "sandbox.workspace-executions" },
    ]) {
        f.job(job as Job);
        expect(await reconcilePiInference(f.options)).toBeNull();
    }
    await expect(reconcilePiInference({ ...f.options, instanceId: "other-instance" })).rejects.toThrow(
        "Foreign Pi recovery owner",
    );
    expect(f.counts()).toEqual({ metered: 0, saved: 0 });
});

test("host workspace admission refusal closes the Pi invocation without claiming code ran", async () => {
    const { piAgentPorts } = await import(
        "../../../src/runtime/instances/composition/execution/agent/engines/pi/ports"
    );
    const { WorkspaceAdmissionRefused } = await import(
        "../../../src/runtime/instances/composition/execution/agent/workspace"
    );
    const h = harness([{ name: "javascript", code: "writeDraft()" }]);
    h.options.base.execute = async () => {
        throw new WorkspaceAdmissionRefused("Workspace not ready; no code submitted");
    };
    const ports = await piAgentPorts(h.options),
        checkpoint = h.record.checkpoint!;
    const decision = await ports.decide(checkpoint, h.options.signal);
    expect(decision.decision.kind).toBe("execute");
    await expect(ports.execute("execution:0", "writeDraft()", h.options.signal)).rejects.toThrow("no code submitted");
    expect(h.state.finished).toBe(true);
    expect(JSON.parse(h.state.action!.result!)).toMatchObject({ notStarted: true });
    expect(h.executions).toHaveLength(0);
    await ports.close();
});

test("repeated stopped inferences wait with backoff and resume without a cumulative retry ceiling", async () => {
    const f = fixture();
    f.approve();
    let now = Date.now();
    f.h.state.entries = Array.from({ length: 3 }, (_, i) => ({
        type: "custom",
        customType: "ulvia.inference-retired/v1",
        data: { runId: f.h.state.runId, pendingId: `older-${i}` },
    }));
    f.job({
        id: "exact-pi-request",
        kind: "llm.requests",
        state: "uncertain",
        updatedAt: new Date(now).toISOString(),
    } as Job);
    expect(await reconcilePiInference({ ...f.options, now: () => now })).toBeNull();
    expect(f.counts()).toEqual({ metered: 0, saved: 0 });
    now += 900001;
    expect((await reconcilePiInference({ ...f.options, now: () => now }))?.pending).toBeNull();
    expect(f.h.executions).toHaveLength(0);
});
test("one thousand trusted inference recoveries keep exact accounting with bounded retry state and no tool replay", async () => {
    const f = fixture();
    f.approve();
    const { SessionManager } = await import("@earendil-works/pi-coding-agent");
    const manager = SessionManager.inMemory("/workspace");
    manager.appendMessage({
        role: "user",
        content: "Keep the authorized task and its verified resources",
        timestamp: 1,
    });
    f.h.state.entries = [manager.getHeader()!, ...manager.getEntries()];
    const before = manager.buildSessionContext();
    for (let i = 0; i < 1000; i++) {
        f.h.record.checkpoint!.pending = { kind: "model", id: `model:${i}` };
        f.h.record.checkpoint!.usage = { ...f.h.state.usage };
        f.h.state.pendingModel = { id: `request-${i}`, digest: "same-task" };
        f.job({
            id: `request-${i}`,
            kind: "llm.requests",
            state: "uncertain",
            updatedAt: new Date(0).toISOString(),
        } as Job);
        const next = await reconcilePiInference(f.options);
        expect(next?.pending).toBeNull();
        expect(f.h.state.entries.length).toBeLessThanOrEqual(10);
        expect(
            SessionManager.inMemory("/workspace", undefined, f.h.state.entries as FileEntry[]).buildSessionContext(),
        ).toEqual(before);
    }
    expect(f.h.state.usage).toEqual({ input: 512000000, output: 32768000 });
    expect(f.h.executions).toHaveLength(0);
});

test("a previous run receipt with the same logical step cannot fence or meter the current run", async () => {
    const f = fixture();
    f.approve();
    f.h.state.entries = [
        {
            type: "custom",
            customType: "ulvia.inference-retired/v1",
            data: { runId: "previous-run", pendingId: "model:36" },
        },
    ];
    const result = await reconcilePiInference(f.options);
    expect(result?.pending).toBeNull();
    expect(f.counts()).toEqual({ metered: 1, saved: 1 });
    expect(f.h.executions).toHaveLength(0);
});

test("cancelled inference settles its exact receipt and closes Pi without executing or resuming", async () => {
    const f = fixture();
    f.h.record.conversation.runs[0]!.state = "cancelled";
    expect(await reconcilePiInference(f.options)).toBeNull();
    expect(f.h.state.finished).toBe(false);
    f.approve();
    const result = await reconcilePiInference(f.options);
    expect(result?.pending).toBeNull();
    expect(result?.usageUncertain).toBe(false);
    expect(result?.usage).toEqual({ input: 512000, output: 32768 });
    expect(f.h.state.finished).toBe(true);
    expect(f.h.state.pendingModel).toBeNull();
    expect(f.h.record.conversation.runs[0]!.state).toBe("cancelled");
    expect(f.h.executions).toHaveLength(0);
    expect(await reconcilePiInference(f.options)).toEqual(result);
    expect(f.counts()).toEqual({ metered: 2, saved: 1 });
});

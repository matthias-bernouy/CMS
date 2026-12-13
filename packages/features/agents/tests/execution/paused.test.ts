import { expect, test } from "bun:test";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import { recoverPausedAgents } from "../../src/core/coordinator/paused";
import { fixture, context } from "../fixture";
async function paused() {
    const f = fixture(async () => {
        throw new Error("No direct execution");
    });
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Retained long task" });
    const r = (await f.store.get("admin-a", id))!;
    r.contextJson = JSON.stringify(context);
    r.checkpoint = newTaskCheckpoint(true);
    r.checkpoint.pending = { kind: "model", id: "model:36" };
    r.checkpoint.usageUncertain = true;
    r.conversation.runs.push({
        id: crypto.randomUUID(),
        state: "paused",
        steps: 36,
        usage: { input: 100, output: 20 },
        usageUncertain: true,
        error: "Interrupted",
        events: [],
    });
    const revision = r.conversation.revision++;
    await f.store.replace(r, revision);
    return { ...f, id };
}
test("only a reconciled inference receipt resumes the same paused run once", async () => {
    const f = await paused();
    let launches = 0;
    f.options.reconcile = async (r) => ({
        ...r.checkpoint!,
        pending: null,
        usageUncertain: false,
        status: "paused",
        usage: { input: 200, output: 40 },
    });
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    const r = (await f.store.get("admin-a", f.id))!;
    expect(r.conversation.runs).toHaveLength(1);
    expect(r.conversation.runs[0]?.state).toBe("running");
    expect(r.lease).toMatchObject(f.options.executor);
    expect(r.checkpoint?.usage).toEqual({ input: 200, output: 40 });
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    expect(launches).toBe(1);
});
test("unknown receipts, cancellation, revocation and concurrent revisions do not relaunch", async () => {
    const f = await paused();
    let launches = 0;
    f.options.reconcile = async () => null;
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    expect(launches).toBe(0);
    f.revoke();
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    expect(launches).toBe(0);
    const cancelled = await paused();
    const r = (await cancelled.store.get("admin-a", cancelled.id))!;
    r.conversation.runs[0]!.state = "cancelled";
    const rev = r.conversation.revision++;
    await cancelled.store.replace(r, rev);
    cancelled.options.reconcile = async () => {
        throw new Error("Must not reconcile cancelled run");
    };
    await recoverPausedAgents(cancelled.options, null, () => {
        launches++;
    });
    expect(launches).toBe(0);
});

test("an invalid older session cannot starve recovery of another conversation in the same page", async () => {
    const f = await paused(),
        bad = (await f.store.get("admin-a", f.id))!,
        good = structuredClone(bad);
    good.conversation.id = crypto.randomUUID();
    good.conversation.runs[0]!.state = "failed";
    await f.store.insert(good);
    const refused: string[] = [],
        launched: string[] = [];
    f.options.recoveryFailed = (id) => {
        refused.push(id);
    };
    f.options.reconcile = async (record) => {
        if (record.conversation.id === bad.conversation.id) {
            throw new Error("Mandatory session field missing");
        }
        return { ...record.checkpoint!, pending: null, usageUncertain: false, status: "paused" };
    };
    await recoverPausedAgents(f.options, null, (record) => {
        launched.push(record.conversation.id);
    });
    expect(refused).toEqual([bad.conversation.id]);
    expect(launched).toEqual([good.conversation.id]);
    expect((await f.store.get("admin-a", bad.conversation.id))?.conversation.runs[0]?.state).toBe("paused");
});

test("an interrupted durable inference remains resumable without appending a false final assistant message", async () => {
    const { finished } = await import("../fixture");
    let decisions = 0;
    const f = fixture(async () => ({
        decide: async () => {
            if (++decisions === 1) {
                throw new Error("Model deadline exceeded");
            }
            return {
                decision: { kind: "finish", outcome: "completed", text: "Continued from retained progress" },
                usage: { input: 1, output: 1 },
            };
        },
        execute: async () => {
            throw new Error("No CMS command may replay");
        },
        review: async () => ({ accepted: true, reason: "Verified", usage: { input: 1, output: 1 } }),
        close: async () => {},
    }));
    const ctx = {
        ...context,
        contractVersion: "2.1.0",
        invocation: {
            contractId: "ulvia/agents",
            capabilityId: "runs.start",
            instanceId: "instance",
            bindingId: "http",
        },
    };
    const id = crypto.randomUUID();
    await f.agent.create(ctx, { id, title: "Retained inference" });
    await f.agent.send(ctx, { conversationId: id, expectedRevision: 1, message: "Continue task" });
    const interrupted = await finished(f, id);
    expect(interrupted.conversation.runs[0]?.state).toBe("paused");
    expect(interrupted.conversation.messages).toEqual([{ role: "user", text: "Continue task" }]);
    expect(interrupted.conversation.runs[0]?.events.at(-1)?.type).toBe("inference.interrupted");
    f.options.reconcile = async (record) => ({
        ...record.checkpoint!,
        pending: null,
        usageUncertain: false,
        status: "paused",
    });
    await f.agent.recover();
    const resumed = await finished(f, id);
    expect(resumed.conversation.messages.map((message) => message.text)).toEqual([
        "Continue task",
        "Continued from retained progress",
    ]);
    expect(resumed.conversation.runs[0]?.state).toBe("succeeded");
    await f.agent.stop();
});

test.each(["model", "review"] as const)("cancel during %s settlement prevents the automatic restart", async (kind) => {
    const f = await paused();
    const record = (await f.store.get("admin-a", f.id))!;
    record.checkpoint!.pending = { kind, id: kind + ":36" };
    const revision = record.conversation.revision++;
    await f.store.replace(record, revision);
    const runId = record.conversation.runs[0]!.id;
    const result = await f.agent.cancel(context, { conversationId: f.id, runId });
    expect(result.requested).toBe(true);
    f.options.reconcile = async (r) => ({ ...r.checkpoint!, pending: null, usageUncertain: false, status: "paused" });
    let launches = 0;
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    expect(launches).toBe(0);
    expect((await f.agent.get(context, f.id)).runs[0]).toMatchObject({ state: "cancelled", usageUncertain: false });
});
test("oversized combined grants refuse admission without changing the saved conversation", async () => {
    const f = fixture(async () => {
        throw new Error("No execution");
    });
    const id = crypto.randomUUID();
    const before = await f.agent.create(context, { id, title: "Constraints" });
    const grants = Array.from({ length: 5 }, (_, i) => ({
        contractId: "ulvia/cms.content",
        capabilityId: "pages.update",
        allowedInputKeys: ["id", "title"],
        inputEqualsJson: JSON.stringify({ id: String(i), title: "T".repeat(6800) }),
    }));
    f.options.authority.retain = async (ctx, allowed) => JSON.stringify({ ctx, allowed });
    await expect(
        f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "test", grants }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(await f.agent.get(context, id)).toEqual(before);
});

test("a cancellation winning the final checkpoint race cannot be overwritten by a retry", async () => {
    const f = await paused();
    const local = (await f.store.get("admin-a", f.id))!;
    local.lease = {
        id: crypto.randomUUID(),
        ...f.options.executor,
        expiresAt: Date.now() + 60000,
        cancelRequested: false,
    };
    const revision = local.conversation.revision++;
    await f.store.replace(local, revision);
    const replace = f.store.replace.bind(f.store);
    let race = true;
    f.store.replace = async (record, expected, mode) => {
        if (race) {
            race = false;
            const concurrent = (await f.store.get("admin-a", f.id))!;
            concurrent.lease!.cancelRequested = true;
            concurrent.conversation.revision++;
            expect(await replace(concurrent, expected)).toBe(true);
        }
        return replace(record, expected, mode);
    };
    await f.agent["change"](local, () => {
        local.lease = null;
    });
    expect((await f.store.get("admin-a", f.id))?.conversation.runs[0]?.state).toBe("cancelled");
});

import { expect, test } from "bun:test";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import { recoverPausedAgents } from "../../src/core/coordinator/paused";
import { fixture, context } from "../fixture";

test("cancelled model receipts settle once without a lease, relaunch or lost cancellation", async () => {
    const f = fixture(async () => {
        throw new Error("Cancelled task must not execute");
    });
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Cancelled inference" });
    const record = (await f.store.get("admin-a", id))!;
    record.contextJson = JSON.stringify(context);
    record.checkpoint = newTaskCheckpoint(true);
    record.checkpoint.pending = { kind: "model", id: "model:7" };
    record.checkpoint.usageUncertain = true;
    record.conversation.runs.push({
        id: crypto.randomUUID(),
        state: "cancelled",
        steps: 7,
        usage: { input: 1, output: 1 },
        usageUncertain: true,
        error: "User cancelled",
        events: [],
    });
    const revision = record.conversation.revision++;
    await f.store.replace(record, revision);
    let launches = 0;
    f.options.reconcile = async () => null;
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    expect((await f.store.get("admin-a", id))?.conversation.runs[0]?.usageUncertain).toBe(true);
    f.options.reconcile = async (value) => ({
        ...value.checkpoint!,
        pending: null,
        usageUncertain: false,
        status: "paused",
        usage: { input: 10, output: 3 },
    });
    f.revoke();
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    expect((await f.store.get("admin-a", id))?.conversation.runs[0]?.usageUncertain).toBe(true);
    f.options.authority.current = async () => {};
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    const settled = (await f.store.get("admin-a", id))!;
    expect(settled.conversation.runs[0]).toMatchObject({
        state: "cancelled",
        error: "User cancelled",
        usageUncertain: false,
        usage: { input: 10, output: 3 },
    });
    expect(settled.lease).toBeNull();
    expect(settled.checkpoint?.pending).toBeNull();
    expect(settled.conversation.messages).toEqual([]);
    expect(settled.conversation.runs[0]?.events.at(-1)?.type).toBe("usage.reconciled");
    await recoverPausedAgents(f.options, null, () => {
        launches++;
    });
    expect(launches).toBe(0);
    expect((await f.store.get("admin-a", id))?.conversation.revision).toBe(settled.conversation.revision);
});

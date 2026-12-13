import { expect, test } from "bun:test";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import { fixture, context } from "../fixture";
async function interrupted(kind: "execution" | "model" | "complete", hostId = "host-a", epoch = "old-epoch") {
    const f = fixture(async () => {
        throw new Error("Recovery must never execute tools or models");
    });
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Interrupted" });
    const record = (await f.store.get("admin-a", id))!;
    record.contextJson = JSON.stringify(context);
    record.lease = { id: crypto.randomUUID(), hostId, epoch, expiresAt: Date.now() + 30000, cancelRequested: false };
    record.checkpoint = newTaskCheckpoint();
    if (kind === "complete") {
        record.checkpoint.status = "completed";
        record.checkpoint.result = { outcome: "completed", text: "Already verified" };
    } else {
        record.checkpoint.pending = { kind, id: "pending-operation" };
    }
    record.conversation.runs.push({
        id: crypto.randomUUID(),
        state: "running",
        steps: 0,
        usage: { input: 0, output: 0 },
        usageUncertain: false,
        error: null,
        events: [],
    });
    record.conversation.revision++;
    await f.store.replace(record, 1);
    return { ...f, id };
}
test("recovery fences interrupted effects and unknown model usage without replay", async () => {
    for (const kind of ["execution", "model"] as const) {
        const f = await interrupted(kind);
        await f.agent.recover();
        const record = (await f.store.get("admin-a", f.id))!;
        expect(record.conversation.runs[0]?.state).toBe("paused");
        expect(record.conversation.runs[0]?.usageUncertain).toBe(kind === "model");
        expect(record.lease).toBeNull();
        expect(record.checkpoint?.pending?.id).toBe("pending-operation");
        await f.agent.recover();
        expect((await f.store.get("admin-a", f.id))?.conversation.revision).toBe(record.conversation.revision);
    }
});
test("recovery finalizes an already verified answer once and leaves other live hosts alone", async () => {
    const f = await interrupted("complete");
    await f.agent.recover();
    await f.agent.recover();
    const record = (await f.store.get("admin-a", f.id))!;
    expect(record.conversation.runs[0]?.state).toBe("succeeded");
    expect(record.conversation.runs[0]?.error).toBeNull();
    expect(record.conversation.messages).toEqual([{ role: "assistant", text: "Already verified" }]);
    const live = await interrupted("execution", "host-b", "epoch-b");
    await live.agent.recover();
    expect((await live.store.get("admin-a", live.id))?.conversation.runs[0]?.state).toBe("running");
});
test("an expired foreign host cannot certify physical cleanup from a completed checkpoint", async () => {
    const f = await interrupted("complete", "host-b", "epoch-b");
    const record = (await f.store.get("admin-a", f.id))!;
    record.lease!.expiresAt = Date.now() - 1;
    const revision = record.conversation.revision++;
    await f.store.replace(record, revision);
    await f.agent.recover();
    expect((await f.store.get("admin-a", f.id))?.conversation.runs[0]?.state).toBe("paused");
});

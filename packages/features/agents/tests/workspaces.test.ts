import { expect, test } from "bun:test";
import { fixture, context } from "./fixture";
test("workspace inspection is lazy and private; foreign users, instances and revoked administrators cannot reach the backend", async () => {
    let calls = 0;
    const f = fixture(
        async () => {
            throw new Error("No run expected");
        },
        async () => {
            calls++;
            return { available: true, workspace: null };
        },
    );
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Private workspace" });
    expect(calls).toBe(0);
    expect(await f.agent.workspace(context, "get", { conversationId: id })).toEqual({
        available: true,
        workspace: null,
        operation: null,
        conversationRevision: 1,
    });
    expect(calls).toBe(1);
    await expect(
        f.agent.workspace({ ...context, subjectId: "admin-b" }, "get", { conversationId: id }),
    ).rejects.toThrow("NOT_FOUND");
    await expect(
        f.agent.workspace({ ...context, siteId: "site-b" }, "delete", {
            conversationId: id,
            expectedIncarnation: 1,
            expectedRevision: 1,
        }),
    ).rejects.toThrow("Forbidden");
    f.revoke();
    await expect(f.agent.workspace(context, "get", { conversationId: id })).rejects.toThrow("Forbidden");
    expect(calls).toBe(1);
});
test("recovery requires explicit memory loss acknowledgement and destructive actions refuse during a run", async () => {
    let calls = 0;
    const f = fixture(
        async () => {
            throw new Error("No run expected");
        },
        async () => {
            calls++;
            return { available: true, workspace: null };
        },
    );
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Recovery" });
    await expect(
        f.agent.workspace(context, "recover", {
            conversationId: id,
            expectedIncarnation: 1,
            expectedRevision: 1,
            acknowledgeMemoryLoss: false,
        }),
    ).rejects.toThrow("INVALID_INPUT");
    expect(calls).toBe(0);
    const record = await f.store.get("admin-a", id);
    record!.conversation.runs.push({
        id: crypto.randomUUID(),
        state: "running",
        steps: 0,
        usage: { input: 0, output: 0 },
        usageUncertain: false,
        events: [],
        error: null,
    });
    record!.conversation.revision++;
    await f.store.replace(record!, 1);
    await expect(
        f.agent.workspace(context, "delete", { conversationId: id, expectedIncarnation: 1, expectedRevision: 1 }),
    ).rejects.toThrow("BUSY");
    await expect(f.agent.workspace(context, "suspend", { conversationId: id, expectedIncarnation: 1 })).rejects.toThrow(
        "BUSY",
    );
    expect(calls).toBe(0);
    await f.agent.workspace(context, "get", { conversationId: id });
    expect(calls).toBe(1);
});

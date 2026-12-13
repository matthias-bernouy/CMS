import { expect, test } from "bun:test";
import { rollConversation } from "../src/core/history/window";
import { fixture, context } from "./fixture";
test("durable conversation windows archive before eviction and can keep accepting turns beyond old ceilings", async () => {
    const f = fixture(async () => {
        throw new Error("No tool execution");
    });
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Long lived" });
    const record = (await f.store.get("admin-a", id))!;
    const archived: unknown[] = [];
    f.options.archiveConversation = async (value) => {
        archived.push(structuredClone(value.conversation));
    };
    for (let i = 0; i < 250; i++) {
        record.conversation.messages.push({ role: "user", text: `Authorized request ${i}` });
        record.conversation.runs.push({
            id: crypto.randomUUID(),
            state: "succeeded",
            steps: 1,
            usage: { input: 100, output: 10 },
            usageUncertain: false,
            error: null,
            events: [],
        });
        await rollConversation(f.options, record, true);
        expect(record.conversation.runs.length).toBeLessThan(40);
    }
    expect(archived.length).toBeGreaterThan(5);
    expect(JSON.stringify(archived)).toContain("Authorized request 0");
    expect(record.conversation.messages.at(-1)?.text).toBe("Authorized request 249");
});
test("an unavailable durable archive refuses eviction and leaves the active record unchanged", async () => {
    const f = fixture(async () => {
        throw new Error("No execution");
    });
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Retained" });
    const record = (await f.store.get("admin-a", id))!;
    record.conversation.messages = Array.from({ length: 80 }, () => ({ role: "user", text: "Retain me" }));
    const before = structuredClone(record);
    await expect(rollConversation(f.options, record, true)).rejects.toThrow("archival");
    expect(record).toEqual(before);
    f.options.archiveConversation = async () => {
        throw new Error("Storage unavailable");
    };
    await expect(rollConversation(f.options, record, true)).rejects.toThrow("Storage unavailable");
    expect(record).toEqual(before);
});

test("reading evicted activity requires both current ownership and exact archived membership", async () => {
    const f = fixture(async () => {
        throw new Error("No execution");
    });
    const conversationId = crypto.randomUUID(),
        runId = crypto.randomUUID();
    const snapshot = structuredClone(await f.agent.create(context, { id: conversationId, title: "Owner archive" }));
    snapshot.runs.push({
        id: runId,
        state: "succeeded",
        steps: 1,
        usage: { input: 1, output: 2 },
        usageUncertain: false,
        error: null,
        events: [],
    });
    let reads = 0;
    f.options.readArchive = async (owner, id) => {
        expect([owner, id]).toEqual(["admin-a", conversationId]);
        return { window: snapshot, nextCursor: null };
    };
    f.options.getArchive = async () => snapshot;
    f.options.history = {
        append: async () => {},
        list: async () => {
            reads++;
            return { items: [], truncated: false, earliestSequence: null, nextCursor: null };
        },
    };
    const input = { conversationId, runId, windowRevision: snapshot.revision };
    const other = { ...context, subjectId: "admin-b" };
    await expect(f.agent.archive(other, { conversationId })).rejects.toThrow();
    await expect(f.agent.events(other, input)).rejects.toThrow();
    await expect(f.agent.events(context, { conversationId, runId })).rejects.toThrow();
    await expect(f.agent.events(context, { ...input, windowRevision: 2 })).rejects.toThrow();
    await expect(f.agent.events(context, { ...input, runId: crypto.randomUUID() })).rejects.toThrow();
    expect(reads).toBe(0);
    expect((await f.agent.archive(context, { conversationId })).window).toEqual(snapshot);
    await f.agent.events(context, input);
    expect(reads).toBe(1);
    f.options.readArchive = async () => {
        f.revoke();
        return { window: snapshot, nextCursor: null };
    };
    await expect(f.agent.archive(context, { conversationId })).rejects.toThrow();
});

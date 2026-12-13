import { expect, test } from "bun:test";
import { fixture, context, finished } from "./fixture";
const completion = {
    decide: async () => ({
        decision: {
            kind: "finish" as const,
            outcome: "completed" as const,
            text: "A new independently requested task",
        },
        usage: { input: 1, output: 1 },
    }),
    review: async () => ({ accepted: true, reason: "Verified", usage: { input: 1, output: 1 } }),
    execute: async () => {
        throw new Error("An old tool must never replay");
    },
    close: async () => {},
};
async function uncertain(usageUncertain = false) {
    const f = fixture(async () => completion),
        id = crypto.randomUUID(),
        runId = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Explicit uncertainty acknowledgement" });
    const record = (await f.store.get("admin-a", id))!;
    record.conversation.runs.push({
        id: runId,
        state: "uncertain",
        steps: 1,
        usage: { input: 1, output: 1 },
        usageUncertain,
        error: "Inspect the submitted effect",
        events: [
            {
                at: new Date().toISOString(),
                type: "progress",
                text: 'uncertainty.acknowledged {"administrator":"admin-a"}',
            },
        ],
    });
    record.conversation.revision++;
    await f.store.replace(record, 1);
    return { f, id, runId };
}
test("only the owner can explicitly acknowledge inspected effects; history and uncertainty remain while a new task becomes possible", async () => {
    const { f, id, runId } = await uncertain();
    const input = { conversationId: id, runId, expectedRevision: 2, acknowledgeUncertainEffects: true };
    await expect(f.agent.acknowledge({ ...context, subjectId: "admin-b" }, input)).rejects.toThrow("NOT_FOUND");
    await expect(f.agent.acknowledge(context, { ...input, acknowledgeUncertainEffects: false })).rejects.toThrow(
        "INVALID_INPUT",
    );
    await expect(f.agent.acknowledge(context, { ...input, expectedRevision: 1 })).rejects.toThrow("REVISION_CONFLICT");
    expect((await f.store.get("admin-a", id))!.conversation.runs[0]!.events).toHaveLength(1);
    const acknowledged = await f.agent.acknowledge(context, input);
    expect((await f.agent.acknowledge(context, input)).conversationRevision).toBe(acknowledged.conversationRevision);
    expect((await f.agent.get(context, id)).runs[0]!.state).toBe("uncertain");
    await f.agent.send(context, {
        conversationId: id,
        expectedRevision: acknowledged.conversationRevision,
        message: "Do a new task using current state",
    });
    const result = await finished(f, id);
    expect(result.conversation.runs[0]!.state).toBe("uncertain");
    expect(result.conversation.runs[0]!.events.filter((e) => e.type === "uncertainty.acknowledged")).toHaveLength(1);
    expect(result.conversation.runs[1]!.state).toBe("succeeded");
    await f.agent.stop();
});
test("acknowledgement never clears unknown model usage or overlaps a workspace operation", async () => {
    const { f, id, runId } = await uncertain(true);
    const input = { conversationId: id, runId, expectedRevision: 2, acknowledgeUncertainEffects: true };
    await expect(f.agent.acknowledge(context, input)).rejects.toThrow("BUSY");
    const record = (await f.store.get("admin-a", id))!;
    expect(record.conversation.runs[0]!.usageUncertain).toBe(true);
    expect(record.conversation.runs[0]!.events).toHaveLength(1);
    record.conversation.runs[0]!.usageUncertain = false;
    record.lease = {
        kind: "workspace",
        action: "delete",
        id: crypto.randomUUID(),
        expiresAt: Date.now() + 10000,
        cancelRequested: false,
        hostId: "host-a",
        epoch: "epoch-a",
        expectedIncarnation: 1,
        expectedRevision: 1,
    };
    record.conversation.revision++;
    await f.store.replace(record, 2);
    await expect(f.agent.acknowledge(context, { ...input, expectedRevision: 3 })).rejects.toThrow("BUSY");
    expect((await f.store.get("admin-a", id))!.lease?.kind).toBe("workspace");
});

test("a new authorized task can inspect a previous missing result without a mandatory acknowledgement", async () => {
    const { f, id } = await uncertain();
    await expect(
        f.agent.send(
            { ...context, subjectId: "admin-b" },
            {
                conversationId: id,
                expectedRevision: 2,
                message: "Inspect current resources",
            },
        ),
    ).rejects.toThrow("NOT_FOUND");
    await f.agent.send(context, { conversationId: id, expectedRevision: 2, message: "Inspect current resources" });
    const result = await finished(f, id);
    expect(result.conversation.runs[0]!.state).toBe("uncertain");
    expect(result.conversation.runs[0]!.events.some((event) => event.type === "uncertainty.acknowledged")).toBe(false);
    expect(result.conversation.runs[1]!.state).toBe("succeeded");
    await f.agent.stop();
});

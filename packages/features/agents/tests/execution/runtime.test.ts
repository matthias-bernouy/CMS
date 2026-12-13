import { expect, test } from "bun:test";
import { fixture, context, finished } from "../fixture";
import type { TaskPorts } from "@bernouy/agent-runtime";
const completion = {
    decide: async () => ({
        decision: { kind: "finish" as const, outcome: "completed" as const, text: "Verified result" },
        usage: { input: 10, output: 2 },
    }),
    review: async () => ({ accepted: true, reason: "Evidence checked", usage: { input: 5, output: 1 } }),
    execute: async () => ({ output: "", uncertain: false }),
    close: async () => {},
};
test("a complete run persists independently reviewed output and only its owner can read it", async () => {
    const f = fixture(async () => completion);
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Private" });
    await expect(f.agent.get({ ...context, subjectId: "admin-b" }, id)).rejects.toThrow("NOT_FOUND");
    await expect(f.agent.get({ ...context, siteId: "site-b" }, id)).rejects.toThrow("Forbidden");
    await f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "Do the task" });
    const result = await finished(f, id);
    expect(result.conversation.runs[0]?.state).toBe("succeeded");
    expect(result.conversation.runs[0]?.usage).toEqual({ input: 15, output: 3 });
    expect(result.conversation.messages.at(-1)?.text).toBe("Verified result");
    expect(await f.agent.list({ ...context, subjectId: "admin-b" }, {})).toEqual({ items: [], nextCursor: null });
    expect((await f.agent.list(context, {})).items[0]).not.toHaveProperty("messages");
    await f.agent.stop();
});
test("cancellation is persisted before signalling an in-flight model; unknown usage remains visible", async () => {
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const decide: TaskPorts["decide"] = async (_state, signal) => {
        entered();
        return new Promise((_resolve, reject) =>
            signal.addEventListener("abort", () => reject(new Error("Aborted")), { once: true }),
        );
    };
    const f = fixture(async () => ({ ...completion, decide }));
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Cancellation" });
    const run = await f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "Start" });
    await started;
    await f.agent.cancel(context, { conversationId: id, runId: run.id });
    const result = await finished(f, id);
    expect(result.conversation.runs[0]?.state).toBe("cancelled");
    expect(result.conversation.runs[0]?.usageUncertain).toBe(true);
    expect(result.lease).toBeNull();
    await f.agent.stop();
});
test("a run retains its lease until cleanup completes so another task cannot overlap", async () => {
    let release!: () => void;
    let entered!: () => void;
    const cleaning = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const cleanup = new Promise<void>((resolve) => {
        release = resolve;
    });
    const f = fixture(async () => ({
        ...completion,
        close: async () => {
            entered();
            await cleanup;
        },
    }));
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Cleanup fence" });
    await f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "Start" });
    await cleaning;
    const current = await f.agent.get(context, id);
    expect(current.runs[0]?.state).toBe("running");
    await expect(
        f.agent.send(context, { conversationId: id, expectedRevision: current.revision, message: "Overlap" }),
    ).rejects.toThrow("BUSY");
    release();
    expect((await finished(f, id)).conversation.runs[0]?.state).toBe("succeeded");
    await f.agent.stop();
});
test("a concurrent persisted cancellation cannot be overwritten by a checkpoint retry", async () => {
    let decisions = 0;
    const f = fixture(async () => ({
        ...completion,
        decide: async () => {
            decisions++;
            return completion.decide();
        },
    }));
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Concurrent cancellation" });
    const replace = f.store.replace.bind(f.store);
    let raced = false;
    f.store.replace = async (record, expected, purpose) => {
        if (!purpose && !raced) {
            raced = true;
            const other = (await f.store.get(record.owner, id))!;
            other.lease!.cancelRequested = true;
            other.conversation.revision++;
            expect(await replace(other, expected, "cancel")).toBe(true);
            return false;
        }
        return replace(record, expected, purpose);
    };
    await f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "Start" });
    const result = await finished(f, id);
    expect(raced).toBe(true);
    expect(decisions).toBe(0);
    expect(result.conversation.runs[0]?.state).toBe("cancelled");
    expect(result.conversation.runs[0]?.usageUncertain).toBe(false);
    expect(result.checkpoint?.pending).toBeNull();
    await f.agent.stop();
});
test("invalid task grants leave persisted conversation state unchanged", async () => {
    const f = fixture(async () => completion);
    const id = crypto.randomUUID();
    const before = await f.agent.create(context, { id, title: "Refused authorization" });
    await expect(
        f.agent.send(context, {
            conversationId: id,
            expectedRevision: 1,
            message: "Edit",
            grants: [{ contractId: "*", capabilityId: "pages.update", allowedInputKeys: [], inputEqualsJson: "{}" }],
        }),
    ).rejects.toThrow("Invalid task authorization");
    expect(await f.agent.get(context, id)).toEqual(before);
});
test("lease expiry during active cleanup cannot finalize the run before physical termination", async () => {
    const entered = Promise.withResolvers<void>(),
        finish = Promise.withResolvers<void>();
    const f = fixture(async () => ({
        ...completion,
        close: async () => {
            entered.resolve();
            await finish.promise;
        },
    }));
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Expired cleanup" });
    await f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "Start" });
    await entered.promise;
    const record = (await f.store.get("admin-a", id))!;
    record.lease!.expiresAt = Date.now() - 1;
    const revision = record.conversation.revision++;
    await f.store.replace(record, revision);
    await f.agent.recover();
    expect((await f.store.get("admin-a", id))?.conversation.runs[0]?.state).toBe("running");
    finish.resolve();
    expect((await finished(f, id)).conversation.runs[0]?.state).toBe("succeeded");
    await f.agent.stop();
});

test("admission reserves room for the eventual assistant response without modifying a full transcript", async () => {
    const f = fixture(async () => completion),
        id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Full transcript" });
    const record = (await f.store.get(context.subjectId!, id))!;
    record.conversation.messages = Array.from({ length: 99 }, () => ({
        role: "user" as const,
        text: "Retained earlier message",
    }));
    await f.store.replace(record, record.conversation.revision);
    await expect(
        f.agent.send(context, {
            conversationId: id,
            expectedRevision: record.conversation.revision,
            message: "New task",
        }),
    ).rejects.toThrow("QUOTA_EXCEEDED");
    expect((await f.store.get(context.subjectId!, id))?.conversation.messages).toEqual(record.conversation.messages);
    expect((await f.store.get(context.subjectId!, id))?.conversation.runs).toEqual([]);
});

test("cleanup diagnostics do not replace a verified task outcome with an uncertain stop", async () => {
    const f = fixture(async () => ({
        ...completion,
        close: async () => {
            throw new Error("Media cleanup unavailable");
        },
    }));
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Verified result and cleanup warning" });
    await f.agent.send(context, { conversationId: id, expectedRevision: 1, message: "Inspect" });
    const record = await finished(f, id);
    expect(record.conversation.runs[0]?.state).toBe("succeeded");
    expect(record.conversation.runs[0]?.events.some((event) => event.type === "cleanup.failed")).toBe(true);
    expect(record.conversation.messages.at(-1)?.text).toBe("Verified result");
    await f.agent.stop();
});

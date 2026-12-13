import { expect, test } from "bun:test";
import { Agents } from "@bernouy/agents";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import { fixture, context, finished } from "../fixture";
test("an invalid terminal receipt releases the abandoned lease without dispatch or an endless Working state", async () => {
    for (const kind of ["model", "execution"] as const) {
        let opened = 0;
        const f = fixture(async () => {
            opened++;
            throw new Error("Must not dispatch");
        });
        const id = crypto.randomUUID();
        await f.agent.create(context, { id, title: "Malformed recovery receipt" });
        const record = (await f.store.get("admin-a", id))!;
        record.checkpoint = newTaskCheckpoint(true);
        record.checkpoint.steps = 1;
        record.checkpoint.pending = { kind, id: `${kind}:1` };
        record.contextJson = JSON.stringify(context);
        record.lease = {
            id: crypto.randomUUID(),
            hostId: "host-a",
            epoch: "epoch-a",
            expiresAt: Date.now() + 60000,
            cancelRequested: false,
        };
        record.conversation.runs.push({
            id: crypto.randomUUID(),
            state: "running",
            steps: 1,
            usage: { input: 0, output: 0 },
            usageUncertain: false,
            events: [],
            error: null,
        });
        const revision = record.conversation.revision++;
        await f.store.replace(record, revision);
        const next = new Agents({
            ...f.options,
            executor: { hostId: "host-a", epoch: "epoch-b" },
            reconcile: async () => {
                throw new Error("Malformed terminal receipt");
            },
        });
        await next.recover();
        const recovered = (await f.store.get("admin-a", id))!;
        expect(recovered.lease).toBeNull();
        expect(recovered.conversation.runs[0]?.state).toBe("blocked");
        expect(recovered.conversation.runs[0]?.error).toContain("receipt could not be validated");
        expect(opened).toBe(0);
        await next.stop();
        await f.agent.stop();
    }
});

test("recovery waits for a live owned execution then continues from its unconfirmed observation without replay", async () => {
    let opened = 0;
    const f = fixture(async () => {
        opened++;
        return {
            decide: async (checkpoint) => {
                expect(checkpoint.observations.at(-1)).toMatchObject({
                    executionId: "execution:1",
                    code: "changeOnce()",
                });
                return {
                    decision: {
                        kind: "finish",
                        outcome: "completed",
                        text: "Current resources inspected; missing write result reported",
                    },
                    usage: { input: 1, output: 1 },
                };
            },
            execute: async () => {
                throw new Error("Old source must never be resubmitted");
            },
            review: async () => ({ accepted: true, reason: "Honest limits", usage: { input: 1, output: 1 } }),
            close: async () => {},
        };
    });
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Wait then verify" });
    const record = (await f.store.get("admin-a", id))!;
    record.checkpoint = newTaskCheckpoint(true);
    record.checkpoint.steps = 1;
    record.checkpoint.pending = { kind: "execution", id: "execution:1" };
    record.checkpoint.nextDecision = { kind: "execute", code: "changeOnce()", text: "Change" };
    record.contextJson = JSON.stringify(context);
    record.lease = {
        id: crypto.randomUUID(),
        hostId: "host-a",
        epoch: "epoch-a",
        expiresAt: Date.now() + 60000,
        cancelRequested: false,
    };
    record.conversation.runs.push({
        id: crypto.randomUUID(),
        state: "running",
        steps: 1,
        usage: { input: 0, output: 0 },
        usageUncertain: false,
        events: [],
        error: null,
    });
    const revision = record.conversation.revision++;
    await f.store.replace(record, revision);
    let terminal = false;
    const next = new Agents({
        ...f.options,
        executor: { hostId: "host-a", epoch: "epoch-b" },
        reconcile: async (source) => {
            const checkpoint = structuredClone(source.checkpoint)!;
            if (!terminal) {
                checkpoint.status = "running";
                return checkpoint;
            }
            if (checkpoint.version !== 2) {
                throw new Error("Durable checkpoint required");
            }
            checkpoint.pending = null;
            checkpoint.nextDecision = null;
            checkpoint.status = "paused";
            checkpoint.observations.push({
                executionId: "execution:1",
                code: "changeOnce()",
                output: '{"outcome":"unconfirmed"}',
            });
            return checkpoint;
        },
    });
    await next.recover();
    expect(opened).toBe(0);
    expect((await f.store.get("admin-a", id))!.lease?.epoch).toBe("epoch-a");
    expect((await next.get(context, id)).runs[0]?.state).toBe("running");
    terminal = true;
    await next.recover();
    await finished(f, id);
    await next.stop();
    expect(opened).toBe(1);
    expect((await next.get(context, id)).runs[0]?.state).toBe("succeeded");
    await f.agent.stop();
});

test("an interrupted execution remains live for automatic receipt reconciliation and never replays its mutation", async () => {
    let writes = 0,
        reads = 0;
    const f = fixture(async () => ({
        decide: async (checkpoint) => ({
            decision:
                checkpoint.steps === 1
                    ? { kind: "execute", code: "writeOnce()", text: "Write" }
                    : checkpoint.steps === 2
                      ? { kind: "execute", code: "inspect()", text: "Inspect" }
                      : { kind: "finish", outcome: "completed", text: "Saved resource read back" },
            usage: { input: 1, output: 1 },
        }),
        execute: async (_id, code) => {
            if (code === "writeOnce()") {
                writes++;
                throw new Error("Execution response lost");
            }
            reads++;
            return { output: "Resource exists", uncertain: false };
        },
        review: async () => ({ accepted: true, reason: "Actual readback", usage: { input: 1, output: 1 } }),
        close: async () => {},
    }));
    f.options.reconcile = async (record) => {
        const checkpoint = structuredClone(record.checkpoint)!;
        if (checkpoint.version !== 2) {
            throw new Error("Durable checkpoint required");
        }
        expect(checkpoint.pending).toEqual({ kind: "execution", id: "execution:1" });
        checkpoint.pending = null;
        checkpoint.nextDecision = null;
        checkpoint.status = "paused";
        checkpoint.observations.push({
            executionId: "execution:1",
            code: "writeOnce()",
            output: "Result missing; inspect resource",
        });
        return checkpoint;
    };
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Automatic execution recovery" });
    await f.agent.send(
        {
            ...context,
            contractVersion: "2.2.0",
            invocation: {
                contractId: "ulvia/agents",
                capabilityId: "runs.start",
                bindingId: "http",
                instanceId: "instance",
            },
        },
        { conversationId: id, expectedRevision: 1, message: "Write and verify" },
    );
    let interrupted;
    for (let index = 0; index < 200; index++) {
        interrupted = (await f.store.get("admin-a", id))!;
        if (interrupted.conversation.runs[0]?.events.some((event) => event.type === "execution.interrupted")) {
            break;
        }
        await Bun.sleep(5);
    }
    expect(interrupted!.conversation.runs[0]?.state).toBe("running");
    expect(interrupted!.conversation.messages).toHaveLength(1);
    interrupted!.lease!.expiresAt = Date.now() - 1;
    const revision = interrupted!.conversation.revision++;
    await f.store.replace(interrupted!, revision);
    await f.agent.recover();
    const result = await finished(f, id);
    expect(result.conversation.runs[0]?.state).toBe("succeeded");
    expect(writes).toBe(1);
    expect(reads).toBe(1);
    expect(
        result.conversation.runs[0]?.events.some(
            (event) => event.type === "run.finished" && event.text.includes("uncertain"),
        ),
    ).toBe(false);
    await f.agent.stop();
});

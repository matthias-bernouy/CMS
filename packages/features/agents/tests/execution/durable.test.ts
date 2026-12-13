import { agentProtocol } from "@bernouy/agents";
import { expect, test } from "bun:test";
import { Agents } from "@bernouy/agents";
import { fixture, context, finished } from "../fixture";
const durableContext = {
    ...context,
    contractVersion: "2.0.1",
    invocation: { contractId: "ulvia/agents", capabilityId: "runs.start", bindingId: "http", instanceId: "instance" },
};
test.each(["2.0.1", "2.1.0", "2.2.0", "2.3.0"])(
    "a renewable lease supports more than 20 minutes without a global task deadline (%s)",
    async (contractVersion) => {
        const taskContext = { ...durableContext, contractVersion };
        let clock = Date.now(),
            checks = 0;
        const f = fixture(async (_record, _signal, assertEvent, authorize) => {
            for (let index = 0; index < 50; index++) {
                clock += 31000;
                await authorize();
                checks++;
            }
            await assertEvent("progress", "Lease renewed beyond the old deadline");
            return {
                decide: async () => ({
                    decision: { kind: "finish", outcome: "completed", text: "Verified" },
                    usage: { input: 900000, output: 1 },
                }),
                review: async () => ({ accepted: true, reason: "Verified", usage: { input: 1, output: 1 } }),
                execute: async () => ({ output: "", uncertain: false }),
                close: async () => {},
            };
        });
        f.options.now = () => clock;
        const id = crypto.randomUUID();
        await f.agent.create(taskContext, { id, title: "Long task" });
        await f.agent.send(taskContext, { conversationId: id, expectedRevision: 1, message: "Continue until done" });
        const result = await finished(f, id);
        expect(checks).toBe(50);
        expect(result.conversation.runs[0]?.state).toBe("succeeded");
        expect(result.conversation.runs[0]?.usage.input).toBeGreaterThan(800000);
        expect(result.lease).toBeNull();
    },
);
test("graceful host handoff and a new coordinator resume the same run with exactly one mutation", async () => {
    const entered = Promise.withResolvers<void>(),
        model = Promise.withResolvers<void>();
    let executions = 0,
        calls = 0;
    const f = fixture(async () => ({
        decide: async () => {
            if (++calls === 1) {
                entered.resolve();
                await model.promise;
                return {
                    decision: { kind: "execute", code: "changeOnce()", text: "Act", memory: "Exact resource plan" },
                    usage: { input: 1, output: 1 },
                };
            }
            return {
                decision: { kind: "finish", outcome: "completed", text: "Verified result" },
                usage: { input: 1, output: 1 },
            };
        },
        review: async () => ({ accepted: true, reason: "Verified", usage: { input: 1, output: 1 } }),
        execute: async () => {
            executions++;
            return { output: "Created exactly once", uncertain: false };
        },
        close: async () => {},
    }));
    const id = crypto.randomUUID();
    await f.agent.create(durableContext, { id, title: "Handoff" });
    const run = await f.agent.send(durableContext, { conversationId: id, expectedRevision: 1, message: "Create once" });
    await entered.promise;
    const stopped = f.agent.stop();
    model.resolve();
    await stopped;
    const parked = await f.store.get(context.subjectId!, id);
    expect(parked?.conversation.runs[0]?.state).toBe("running");
    expect(parked?.checkpoint?.pending).toBeNull();
    expect(executions).toBe(0);
    const next = new Agents({ ...f.options, executor: { hostId: "host-a", epoch: "epoch-b" } });
    await next.recover();
    const result = await finished(f, id);
    expect(result.conversation.runs[0]?.id).toBe(run.id);
    expect(result.conversation.runs[0]?.state).toBe("succeeded");
    expect(executions).toBe(1);
    expect(calls).toBe(2);
    expect(result.conversation.messages).toHaveLength(2);
    await next.stop();
});

test("cancelled or revoked durable handoffs never restart a saved proposal", async () => {
    for (const revoked of [false, true]) {
        const entered = Promise.withResolvers<void>(),
            gate = Promise.withResolvers<void>();
        let executed = 0;
        const f = fixture(async () => ({
            decide: async () => {
                entered.resolve();
                await gate.promise;
                return {
                    decision: { kind: "execute", code: "changeOnce()", text: "Act" },
                    usage: { input: 1, output: 1 },
                };
            },
            execute: async () => {
                executed++;
                return { output: "changed", uncertain: false };
            },
            review: async () => ({ accepted: true, reason: "Verified", usage: { input: 1, output: 1 } }),
            close: async () => {},
        }));
        const id = crypto.randomUUID();
        await f.agent.create(durableContext, { id, title: "Stopped handoff" });
        const run = await f.agent.send(durableContext, {
            conversationId: id,
            expectedRevision: 1,
            message: "Create once",
        });
        await entered.promise;
        const stopped = f.agent.stop();
        gate.resolve();
        await stopped;
        if (revoked) {
            f.revoke();
        } else {
            await f.agent.cancel(durableContext, { conversationId: id, runId: run.id });
        }
        const next = new Agents({ ...f.options, executor: { hostId: "host-a", epoch: "epoch-b" } });
        await next.recover();
        const record = await f.store.get(context.subjectId!, id);
        expect(record?.conversation.runs[0]?.state).toBe(revoked ? "blocked" : "cancelled");
        expect(record?.lease).toBeNull();
        expect(executed).toBe(0);
        await next.stop();
    }
});

test("new release behavior is explicit and never widens unrecognized retained versions", () => {
    expect(agentProtocol("2.3.0")).toEqual({ workspace: true, userRights: true, durable: true, diagnostics: true });
    expect(agentProtocol("1.1.0")).toEqual({ workspace: true, userRights: false, durable: false, diagnostics: false });
    for (const version of [undefined, "1.0.0", "2.4.0", "2.3.0-beta"]) {
        expect(agentProtocol(version)).toEqual({
            workspace: false,
            userRights: false,
            durable: false,
            diagnostics: false,
        });
    }
});

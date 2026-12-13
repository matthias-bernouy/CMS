import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { MongoClient } from "mongodb";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { createEnvelopeSecretCrypto } from "../../../src/runtime/stores/envelopeCrypto";
import { piSessions } from "../../../src/runtime/instances/composition/execution/agent/engines/pi/store";
import type { ExecutionBudgets } from "../../../src/runtime/instances/composition/execution/accounting/budgets";
import { harness } from "./harness";
const native = process.env.ULVIA_RUN_PI_MONGO === "1" ? test : test.skip;
for (const terminalState of ["uncertain", "failed", "cancelled", "blocked"] as const) {
    native(
        `encrypted Pi sessions isolate owners and instances, reserve storage and reconcile prior ${terminalState} tool`,
        async () => {
            const root = resolve(import.meta.dir, "../../../../../../artifacts/agent-system");
            const allocation = process.env.ULVIA_PI_TEST_MONGO
                ? { mongoUrl: process.env.ULVIA_PI_TEST_MONGO }
                : await Bun.file(`${root}/pi/allocation.json`).json();
            const mongo = new MongoClient(allocation.mongoUrl);
            await mongo.connect();
            const db = mongo.db(`pi_session_test_${crypto.randomUUID().replaceAll("-", "")}`);
            try {
                const fields = await createFieldCrypto(
                    "default",
                    await createEnvelopeSecretCrypto(db, {
                        activeKeyId: "fixture",
                        keysHex: { fixture: randomBytes(32).toString("hex") },
                        rotateOnStart: false,
                    }),
                    db,
                );
                const holds: unknown[] = [];
                const budgets = {
                    source: async () => "provider-owner",
                    hold: async (...args: unknown[]) => {
                        holds.push(args);
                    },
                } as unknown as ExecutionBudgets;
                const loadA = await piSessions(db, fields, "instance-a", budgets);
                const loadB = await piSessions(db, fields, "instance-b", budgets);
                const h = harness([]);
                h.record.contextJson = JSON.stringify({ pin: "pin-a" });
                const first = await loadA(h.record),
                    stale = await loadA(h.record);
                first.state.sequence = 4;
                await first.save();
                await expect(stale.save()).rejects.toThrow("revision changed");
                expect((await loadA(h.record)).state.sequence).toBe(4);
                expect((await loadA({ ...h.record, owner: "foreign-user" })).state.sequence).toBe(0);
                expect((await loadB(h.record)).state.sequence).toBe(0);
                expect(holds).toHaveLength(3);
                expect(holds[0]).toEqual([
                    "provider-owner",
                    `pi-session:${h.record.conversation.id}`,
                    { "agents.eventBytes": 4 * 1024 * 1024 },
                ]);
                await expect(
                    loadA({ ...h.record, contextJson: JSON.stringify({ pin: "foreign-pin" }) }),
                ).rejects.toThrow("pin changed");
                const row = await db
                    .collection("agent_pi_sessions")
                    .findOne({ scope: "instance-a", owner: h.record.owner });
                expect(JSON.stringify(row)).not.toContain('"pin":"pin-a"');
                const predecessor = await loadA(h.record);
                predecessor.state.action = {
                    toolId: "uncertain-tool",
                    name: "javascript",
                    code: "changeOnce()",
                    text: "",
                    outcome: "completed",
                    executionId: "execution:4",
                    timestamp: Date.now(),
                    result: null,
                };
                await predecessor.save();
                const oldRun = h.record.conversation.runs[0]!;
                Object.assign(oldRun, { state: terminalState, usageUncertain: false, events: [] });
                const nextId = crypto.randomUUID();
                h.record.conversation.runs.push({ ...oldRun, id: nextId, state: "running", events: [] });
                h.record.contextJson = JSON.stringify({ pin: "reviewed-pin-b" });
                oldRun.usageUncertain = true;
                await expect(loadA(h.record)).rejects.toThrow("Previous Pi run requires reconciliation");
                oldRun.usageUncertain = false;
                const resumed = await loadA(h.record);
                expect(resumed.state.pin).toBe("reviewed-pin-b");
                expect(resumed.newRun).toBe(true);
                expect(resumed.state.runId).toBe(nextId);
                expect(resumed.state.action?.result).toContain("No old operation was replayed");
                expect(resumed.state.usage).toEqual({ input: 0, output: 0 });
                first.state.action = {
                    toolId: "tool-test",
                    name: "javascript",
                    code: randomBytes(4 * 1024 * 1024).toString("base64"),
                    text: "",
                    outcome: "completed",
                    executionId: "execution:1",
                    timestamp: Date.now(),
                    result: null,
                };
                await expect(first.save()).rejects.toThrow("Private resource retention limit exceeded");
                expect((await loadA(h.record)).state.sequence).toBe(4);
            } finally {
                await db.dropDatabase();
                await mongo.close();
            }
        },
    );
}

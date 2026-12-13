import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { MongoClient } from "mongodb";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import type { ExecutionBudgets } from "../../../../src/runtime/instances/composition/execution/accounting/budgets";
import { createEnvelopeSecretCrypto } from "../../../../src/runtime/stores/envelopeCrypto";
import { piSessions } from "../../../../src/runtime/instances/composition/execution/agent/engines/pi/store";
import { piJournalRecords } from "../../../../src/runtime/instances/composition/execution/agent/engines/piCodec";
import { harness } from "../../pi/harness";

const native = process.env.ULVIA_RUN_PI_MONGO === "1" ? test : test.skip;
native(
    "compressed Pi journals exceed four MiB of history while retaining the same reservation, CAS and owner isolation",
    async () => {
        const root = resolve(import.meta.dir, "../../../../../../../artifacts/agent-system");
        const config = process.env.ULVIA_PI_TEST_MONGO
            ? { mongoUrl: process.env.ULVIA_PI_TEST_MONGO }
            : await Bun.file(`${root}/pi/allocation.json`).json();
        const mongo = new MongoClient(config.mongoUrl);
        await mongo.connect();
        const db = mongo.db(`pi_codec_test_${crypto.randomUUID().replaceAll("-", "")}`);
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
            const h = harness([]);
            h.record.contextJson = JSON.stringify({ pin: "exact-pin" });
            const reservations: unknown[] = [];
            const budgets = {
                source: async () => "provider",
                hold: async (...args: unknown[]) => {
                    reservations.push(args);
                },
            } as unknown as ExecutionBudgets;
            const load = await piSessions(db, fields, "instance", budgets);
            const current = await load(h.record);
            const manager = SessionManager.inMemory("/workspace");
            for (let i = 0; i < 160; i++) {
                manager.appendMessage({
                    role: "toolResult",
                    toolCallId: `confirmed-${i}`,
                    toolName: "javascript",
                    content: [{ type: "text", text: `Evidence ${i}: ${"x".repeat(32768)}` }],
                    isError: false,
                    timestamp: Date.now(),
                });
            }
            current.state.entries = [manager.getHeader()!, ...manager.getEntries()];
            expect(Buffer.byteLength(JSON.stringify(current.state))).toBeGreaterThan(4 * 1024 ** 2);
            await current.save();
            const restored = await load(h.record);
            expect(restored.state).toEqual(current.state);
            expect(reservations).toHaveLength(1);
            expect(reservations[0]).toEqual([
                "provider",
                `pi-session:${h.record.conversation.id}`,
                { "agents.eventBytes": 4 * 1024 ** 2 },
            ]);
            const row = await db.collection("agent_pi_sessions").findOne({ scope: "instance", owner: h.record.owner });
            const stored = JSON.parse(await fields.decrypt(row!.payload));
            expect(stored.format).toBe("ulvia-pi-payload/v1");
            expect(Buffer.byteLength(JSON.stringify(stored))).toBeLessThan(4 * 1024 ** 2);
            const records = piJournalRecords(db, "instance", fields);
            expect(
                await records.replace(
                    h.record.owner,
                    h.record.conversation.id,
                    100,
                    current.state.revision - 1,
                    current.state,
                ),
            ).toBe(false);
            const { _id, ...copy } = row!;
            await db.collection("agent_pi_sessions").insertOne({ ...copy, scope: "foreign", owner: "other" });
            await expect(
                piJournalRecords(db, "foreign", fields).get("other", h.record.conversation.id),
            ).rejects.toThrow("binding mismatch");
            expect((await load(h.record)).state).toEqual(current.state);
        } finally {
            await db.dropDatabase();
            await mongo.close();
        }
    },
    30000,
);

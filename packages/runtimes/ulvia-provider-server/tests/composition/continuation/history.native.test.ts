import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { MongoClient } from "mongodb";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { createEnvelopeSecretCrypto } from "../../../src/runtime/stores/envelopeCrypto";
import { evidenceExpiry } from "../../../src/runtime/instances/composition/execution/accounting/retention/expiry";
import { agentHistory } from "../../../src/runtime/instances/composition/execution/stores/history/journal";
import type { ExecutionBudgets } from "../../../src/runtime/instances/composition/execution/accounting/budgets";
const native = process.env.ULVIA_RUN_AGENT_CONTINUATION === "1" ? test : test.skip;
native(
    "encrypted journal pagination, durable retention, concurrent CAS and tenant isolation on Mongo",
    async () => {
        const root = resolve(import.meta.dir, "../../../../../../artifacts/agent-system");
        const mongoUrl =
            process.env.ULVIA_DIAGNOSTICS_TEST_MONGO ??
            (await Bun.file(`${root}/visual/allocation.json`).json()).mongoUrl;
        const mongo = new MongoClient(mongoUrl);
        await mongo.connect();
        const db = mongo.db(`agent_continuation_${crypto.randomUUID().replaceAll("-", "")}`);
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
            let holds = 0;
            const budgets = {
                source: async () => "source",
                hold: async () => {
                    holds++;
                },
            } as unknown as ExecutionBudgets;
            const history = await agentHistory(db, fields, "instance-a", budgets);
            const event = (index: number) => ({
                at: new Date().toISOString(),
                type: "progress",
                text: `item-${index}`,
            });
            for (let i = 0; i < 80; i++) {
                await history.api.append("admin", "conversation", "run", event(i));
            }
            let cursor = 0;
            const sequences: number[] = [];
            do {
                const page = await history.api.list("admin", "conversation", "run", cursor, 30);
                expect(page.items.length).toBeLessThanOrEqual(30);
                sequences.push(...page.items.map((item) => item.sequence));
                cursor = page.nextCursor ?? 0;
            } while (cursor);
            expect(sequences).toEqual(Array.from({ length: 80 }, (_, i) => i + 1));
            expect(holds).toBe(5);
            expect((await history.api.list("foreign", "conversation", "run", 0, 30)).items).toEqual([]);
            const other = await agentHistory(db, fields, "instance-b", budgets);
            expect((await other.api.list("admin", "conversation", "run", 0, 30)).items).toEqual([]);
            await expect(history.api.list("admin", "conversation", "run", -1, 30)).rejects.toThrow();
            await expect(history.api.list("admin", "conversation", "run", 0, 51)).rejects.toThrow();
            await Promise.all([
                history.api.append("admin", "conversation", "run", event(80)),
                history.api.append("admin", "conversation", "run", event(81)),
            ]);
            expect(
                (await history.api.list("admin", "conversation", "run", 80, 30)).items.map((e) => e.sequence),
            ).toEqual([81, 82]);
            for (let i = 82; i < 200; i++) {
                await history.api.append("admin", "conversation", "run", event(i));
            }
            const denied = await agentHistory(db, fields, "denied-instance", {
                ...budgets,
                hold: async () => {
                    throw new Error("finite quota");
                },
            } as unknown as ExecutionBudgets);
            await expect(denied.api.append("admin", "conversation", "run", event(0))).rejects.toThrow("finite quota");
            expect(await db.collection("agent_activity_heads").countDocuments({ scope: "denied-instance" })).toBe(0);
            expect(await db.collection("agent_activity_pages").countDocuments({ scope: "instance-a" })).toBe(12);
            const retained = await history.api.list("admin", "conversation", "run", 0, 30);
            expect(retained.truncated).toBe(false);
            expect(retained.earliestSequence).toBe(1);
            expect(
                (await db.collection("agent_activity_pages").indexes()).some(
                    (index) => index.expireAfterSeconds !== undefined,
                ),
            ).toBe(false);
            expect(
                (await db.collection("agent_activity_heads").findOne({ scope: "instance-a" }))!.expiresAt,
            ).toBeNull();
            const row = await db.collection("agent_activity_heads").findOne({ scope: "instance-a" });
            expect(JSON.stringify(row)).not.toContain("item-199");
            await db.collection("agent_activity_heads").insertOne({ ...row!, _id: undefined, scope: "instance-b" });
            await expect(other.api.list("admin", "conversation", "run", 0, 30)).rejects.toThrow("binding mismatch");
            await db
                .collection("agent_activity_pages")
                .updateMany({ scope: "instance-a" }, { $set: { expiresAt: new Date(0) } });
            await db
                .collection("agent_activity_heads")
                .updateMany({ scope: "instance-a" }, { $set: { expiresAt: new Date(0) } });
            const expired = await history.api.list("admin", "conversation", "run", 0, 30);
            expect(expired.items).toEqual([]);
            expect(expired.truncated).toBe(true);
            await history.sweep();
            await history.api.append("admin", "conversation", "run", event(200));
            const resumed = await history.api.list("admin", "conversation", "run", 0, 30);
            expect(resumed.items[0]?.sequence).toBeGreaterThan(200);
            expect(resumed.truncated).toBe(true);
            const compacted: string[] = [],
                runId = crypto.randomUUID();
            const expiry = await evidenceExpiry(
                db,
                fields,
                "instance-a",
                async (owner, id) => {
                    expect(owner).toBe("private-owner");
                    compacted.push(id);
                },
                0,
            );
            await expiry.schedule("private-owner", runId, 9);
            await expiry.schedule("private-owner", runId, 9);
            await expiry.sweep();
            expect(compacted).toHaveLength(12);
            await expiry.sweep();
            expect(compacted).toHaveLength(24);
            await expiry.sweep();
            expect(compacted).toHaveLength(27);
            expect(new Set(compacted).size).toBe(27);
            await expiry.sweep();
            expect(compacted).toHaveLength(27);
        } finally {
            await db.dropDatabase();
            await mongo.close();
        }
    },
    60000,
);

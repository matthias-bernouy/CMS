import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { MongoSourceDelegationStore } from "@bernouy/cms-gateway/source/delegation/mongo";
import { sourceDelegationHash, SOURCE_DELEGATION_LIMITS } from "@bernouy/cms-gateway/source/delegation";
import { delegationFixture, ticket } from "../../../../packages/platform/gateway/tests/access/sources/fixture";
import { contentMongo } from "../../content/mongo";
import type { CommandStartedEvent } from "mongodb";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Mongo delegation ledger", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("native records persist across adapters, quota consumption is atomic and closure is scoped", async () => {
        const db = mongo.client.db(`source_delegation_${crypto.randomUUID()}`);
        try {
            const f = await delegationFixture();
            const now = Date.now();
            const record = { ...f.record, createdAt: now, expiresAt: now + 15_000 };
            const store = new MongoSourceDelegationStore(db, f.scope);
            await store.init();
            const created = await Promise.all(Array.from({ length: 12 }, () => store.create(record, now)));
            expect(created.filter(Boolean)).toHaveLength(1);
            const restored = new MongoSourceDelegationStore(db, f.scope);
            expect(await restored.get(f.reference, now)).toEqual(record);
            const consumed = await Promise.all(Array.from({ length: 64 }, () => restored.consume(f.reference, now, 0)));
            expect(consumed.filter(Boolean)).toHaveLength(32);
            expect(await restored.consume(f.reference, now, 0)).toBe(false);
            expect(await restored.get(f.reference, now)).toEqual(record);
            expect(await restored.get(f.reference, record.expiresAt)).toBeNull();
            expect(await restored.consume(f.reference, record.expiresAt, 0)).toBe(false);
            await restored.close(f.reference, crypto.randomUUID());
            expect(await restored.get(f.reference, now)).not.toBeNull();
            await restored.close(f.reference, record.requestId);
            expect(await restored.get(f.reference, now)).toBeNull();
            const queries: string[] = [];
            const started = (event: CommandStartedEvent) => {
                if (event.command.$db === db.databaseName) {
                    queries.push(event.commandName);
                }
            };
            mongo.client.on("commandStarted", started);
            try {
                for (const patch of [{ instanceId: "foreign-cms" }, { siteId: "foreign-site" }]) {
                    await expect(restored.get({ ...f.reference, ...patch }, now)).rejects.toThrow();
                    await expect(restored.consume({ ...f.reference, ...patch }, now, 1)).rejects.toThrow();
                    await expect(restored.close({ ...f.reference, ...patch }, record.requestId)).rejects.toThrow();
                    await expect(restored.create({ ...record, ...patch }, now)).rejects.toThrow();
                }
                expect(queries).toEqual([]);
            } finally {
                mongo.client.off("commandStarted", started);
            }
        } finally {
            await db.dropDatabase();
        }
    });

    test("simultaneous native root creation never exceeds capacity; independent CMS scopes and byte quotas stay isolated", async () => {
        const db = mongo.client.db(`source_delegation_capacity_${crypto.randomUUID()}`);
        try {
            const f = await delegationFixture();
            const now = Date.now();
            const record = { ...f.record, createdAt: now, expiresAt: now + 15_000 };
            const store = new MongoSourceDelegationStore(db, f.scope);
            await store.init();
            const results = await Promise.all(
                Array.from({ length: 260 }, (_, index) =>
                    store.create({ ...record, hash: sourceDelegationHash(ticket(index)) }, now),
                ),
            );
            expect(results.filter(Boolean)).toHaveLength(SOURCE_DELEGATION_LIMITS.activeRoots);
            expect((await db.collection("cms_source_delegations").findOne({}))?.count).toBe(256);
            const foreign = { ...f.scope, instanceId: "independent-cms" };
            const other = new MongoSourceDelegationStore(db, foreign);
            const otherRecord = { ...record, ...foreign, selectionState: { ...record.selectionState, ...foreign } };
            expect(await other.create(otherRecord, now)).toBe(true);
            const reference = { ...foreign, hash: otherRecord.hash };
            const bytes = await Promise.all(
                Array.from({ length: 10 }, () => other.consume(reference, now, 1024 * 1024)),
            );
            expect(bytes.filter(Boolean)).toHaveLength(4);
            expect(await other.consume(reference, now, -1)).toBe(false);
            expect(await other.get(reference, now)).toEqual(otherRecord);
            expect(await db.collection("cms_source_delegations").countDocuments()).toBe(2);
        } finally {
            await db.dropDatabase();
        }
    }, 30_000);
});

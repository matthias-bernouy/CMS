import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { MongoSourceDelegationStore } from "@bernouy/cms-gateway/source/delegation/mongo";
import { sourceDelegationHash } from "@bernouy/cms-gateway/source/delegation";
import { delegationFixture, ticket } from "../../../../packages/platform/gateway/tests/access/sources/fixture";
import { contentMongo } from "../../content/mongo";
import type { CommandStartedEvent, CommandSucceededEvent } from "mongodb";
import { Decimal128 } from "mongodb";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Mongo delegation bounds", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("two projected reads load only one bounded root, ignoring unrelated stored fields", async () => {
        const db = mongo.client.db(`source_delegation_bounds_${crypto.randomUUID()}`);
        try {
            const f = await delegationFixture();
            const now = Date.now();
            const record = { ...f.record, createdAt: now, expiresAt: now + 15_000 };
            const store = new MongoSourceDelegationStore(db, f.scope);
            await store.init();
            await store.create(record, now);
            const rows = db.collection("cms_source_delegations");
            await rows.updateOne(
                {},
                {
                    $set: {
                        unrelated: "x".repeat(4 * 1024 * 1024),
                        "entries.0.unrelated": "x".repeat(4 * 1024 * 1024),
                    },
                },
            );
            const queries: Record<string, any>[] = [];
            const replies: unknown[] = [];
            const ids = new Set<number>();
            const started = (event: CommandStartedEvent) => {
                if (event.command.find && event.command.$db === db.databaseName) {
                    queries.push(event.command);
                    ids.add(event.requestId);
                }
            };
            const succeeded = (event: CommandSucceededEvent) => {
                if (ids.has(event.requestId)) {
                    replies.push(event.reply.cursor.firstBatch);
                }
            };
            mongo.client.on("commandStarted", started);
            mongo.client.on("commandSucceeded", succeeded);
            try {
                expect(await store.get(f.reference, now)).toEqual(record);
                expect(queries).toHaveLength(2);
                expect(JSON.stringify(queries[0]!.projection)).not.toContain('"canonicalJson":1');
                expect(JSON.stringify(replies)).not.toContain("unrelated");
                expect(Buffer.byteLength(JSON.stringify(replies))).toBeLessThan(
                    Buffer.byteLength(JSON.stringify(record)) + 2048,
                );
                expect((replies[0] as any[])[0].summary.live).toHaveLength(1);
                queries.length = 0;
                expect(await store.get({ ...f.reference, hash: sourceDelegationHash(ticket(1000)) }, now)).toBeNull();
                expect(queries).toHaveLength(1);
            } finally {
                mongo.client.off("commandStarted", started);
                mongo.client.off("commandSucceeded", succeeded);
            }
        } finally {
            await db.dropDatabase();
        }
    });

    test("malformed mandatory state and oversized canonical bodies refuse without changing ledger state", async () => {
        const db = mongo.client.db(`src_delegate_corrupt_${crypto.randomUUID()}`);
        try {
            const f = await delegationFixture();
            const now = Date.now();
            const record = { ...f.record, createdAt: now, expiresAt: now + 15_000 };
            const store = new MongoSourceDelegationStore(db, f.scope);
            await store.init();
            await store.create(record, now);
            const rows = db.collection("cms_source_delegations");
            const baseline = (await rows.findOne({}))!;
            for (const change of [
                { $unset: { format: "" } },
                { $unset: { revision: "" } },
                { $unset: { entries: "" } },
                { $unset: { "entries.0.bytes": "" } },
                { $unset: { "entries.0.recordDigest": "" } },
                { $set: { "entries.0.canonicalJson": "x".repeat(128 * 1024) } },
                { $set: { "entries.0.usedBytes": -1 } },
                { $set: { "entries.0.usedBytes": Decimal128.fromString("0") } },
                { $set: { count: 1000 } },
            ]) {
                await rows.replaceOne({ _id: baseline._id }, baseline);
                await rows.updateOne({ _id: baseline._id }, change);
                const invalid = await rows.findOne({ _id: baseline._id });
                await expect(store.get(f.reference, now)).rejects.toThrow();
                await expect(store.consume(f.reference, now, 1)).rejects.toThrow();
                await expect(
                    store.create({ ...record, hash: sourceDelegationHash(ticket(1000)) }, now),
                ).rejects.toThrow();
                await expect(store.close(f.reference, record.requestId)).rejects.toThrow();
                expect(await rows.findOne({ _id: baseline._id })).toEqual(invalid);
            }
            await rows.replaceOne({ _id: baseline._id }, baseline);
            await rows.updateOne(
                { _id: baseline._id },
                { $set: { "entries.0.recordDigest": `sha256:${"b".repeat(64)}` } },
            );
            await expect(store.get(f.reference, now)).rejects.toThrow("metadata preflight");
        } finally {
            await db.dropDatabase();
        }
    });
});

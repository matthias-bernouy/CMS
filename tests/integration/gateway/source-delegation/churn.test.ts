import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { MongoSourceDelegationStore } from "@bernouy/cms-gateway/source/delegation/mongo";
import { delegationFixture } from "../../../../packages/platform/gateway/tests/access/sources/fixture";
import { contentMongo } from "../../content/mongo";
import type { Db, Document, FindOptions } from "mongodb";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Mongo delegation read fences", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("counter-only updates between metadata/body reads do not invalidate immutable root evidence", async () => {
        const db = mongo.client.db(`source_delegate_churn_${crypto.randomUUID()}`);
        try {
            const f = await delegationFixture();
            const now = Date.now();
            const record = { ...f.record, createdAt: now, expiresAt: now + 15_000 };
            const store = new MongoSourceDelegationStore(db, f.scope);
            await store.init();
            await store.create(record, now);
            const rows = db.collection("cms_source_delegations");
            let reads = 0;
            let changed = false;
            const wrapped = {
                collection: () => ({
                    findOne: async (filter: Document, options?: FindOptions) => {
                        reads++;
                        const value = await rows.findOne(filter, options);
                        if (options?.projection?.summary && !changed) {
                            changed = true;
                            expect(await store.consume(f.reference, now, 0)).toBe(true);
                        }
                        return value;
                    },
                }),
            } as unknown as Db;
            const reader = new MongoSourceDelegationStore(wrapped, f.scope);
            expect(await reader.get(f.reference, now)).toEqual(record);
            expect(reads).toBe(2);
            expect((await rows.findOne({}))?.revision).toBe(2);
        } finally {
            await db.dropDatabase();
        }
    });
});

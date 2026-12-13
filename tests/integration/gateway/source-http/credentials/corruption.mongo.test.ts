import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { Decimal128 } from "mongodb";
import { asBuffer } from "@bernouy/envelope-crypto";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { contentMongo } from "../../../content/mongo";
import { credentialIdentity as identity, credentialClock, credentialCrypto, FORWARD_SECRET } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "native Source credential corruption refusals",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);

        test("missing/oversized metadata, decimal revisions and malformed encryption headers refuse before decryption without repair", async () => {
            const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
            try {
                const crypto = credentialCrypto(db);
                let decryptions = 0;
                const store = new MongoSourceCredentialStore(
                    db,
                    {
                        encrypt: crypto.encrypt.bind(crypto),
                        decrypt: async (...args) => {
                            decryptions++;
                            return crypto.decrypt(...args);
                        },
                    },
                    credentialClock,
                );
                await store.init();
                await store.create({ identity, secret: FORWARD_SECRET });
                const rows = db.collection("cms_source_credentials");
                const original = (await rows.findOne({}))!;
                for (const patch of [
                    { format: "legacy" },
                    { revision: Decimal128.fromString("1") },
                    { revision: 1.5 },
                    { fingerprint: "x".repeat(4 * 1024 * 1024) },
                    { "identity.sourceId": "x".repeat(4 * 1024 * 1024) },
                    { "payload.iv": Buffer.alloc(13) },
                    { "payload.ciphertext": Buffer.alloc(8192) },
                    { status: "revoked" },
                    { bytes: 0 },
                    { updatedAt: "2026-12-12T10:00:00.000Z" },
                ]) {
                    await rows.replaceOne({ _id: original._id }, original);
                    await rows.updateOne({ _id: original._id }, { $set: patch });
                    const before = await rows.findOne({});
                    const count = decryptions;
                    await expect(store.read(identity)).rejects.toThrow();
                    await expect(store.create({ identity, secret: FORWARD_SECRET })).rejects.toThrow();
                    await expect(store.revoke(identity, 1)).rejects.toThrow();
                    expect(decryptions).toBe(count);
                    expect(await rows.findOne({})).toEqual(before);
                }
                await rows.replaceOne({ _id: original._id }, original);
                await rows.updateOne({ _id: original._id }, { $unset: { createdAt: "" } });
                await expect(store.state(identity)).rejects.toThrow();
            } finally {
                await db.dropDatabase();
            }
        });

        test("a damaged encrypted value refuses read, retry and revocation without replacing the existing record", async () => {
            const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
            try {
                const store = new MongoSourceCredentialStore(db, credentialCrypto(db), credentialClock);
                await store.init();
                await store.create({ identity, secret: FORWARD_SECRET });
                const rows = db.collection("cms_source_credentials");
                const original = (await rows.findOne({}))!;
                const damaged = Buffer.from(asBuffer(original.payload.ciphertext));
                damaged[0]! ^= 1;
                await rows.updateOne({ _id: original._id }, { $set: { "payload.ciphertext": damaged } });
                const before = await rows.findOne({});
                await expect(store.read(identity)).rejects.toThrow();
                await expect(store.create({ identity, secret: FORWARD_SECRET })).rejects.toThrow();
                await expect(store.revoke(identity, 1)).rejects.toThrow();
                expect(await rows.findOne({})).toEqual(before);
            } finally {
                await db.dropDatabase();
            }
        });

        test("concurrent revocations preserve one terminal tombstone and stale clock/revision attempts leave state unchanged", async () => {
            const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
            try {
                const store = new MongoSourceCredentialStore(db, credentialCrypto(db), credentialClock);
                await store.init();
                const original = await store.create({ identity, secret: FORWARD_SECRET });
                await expect(store.revoke(identity, 2)).rejects.toThrow("revision");
                const backwards = new MongoSourceCredentialStore(
                    db,
                    credentialCrypto(db),
                    () => "2026-12-12T00:00:00.000Z",
                );
                await expect(backwards.revoke(identity, 1)).rejects.toThrow("clock");
                expect(await store.state(identity)).toEqual(original);
                const results = await Promise.allSettled(Array.from({ length: 12 }, () => store.revoke(identity, 1)));
                expect(results.some(({ status }) => status === "fulfilled")).toBe(true);
                expect(await store.state(identity)).toMatchObject({ status: "revoked", revision: 2 });
                expect(await db.collection("cms_source_credentials").countDocuments()).toBe(1);
            } finally {
                await db.dropDatabase();
            }
        });
    },
);

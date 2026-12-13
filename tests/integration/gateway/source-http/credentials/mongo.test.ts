import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { sourceCredentialKeyId, sourceCredentialFingerprint } from "@bernouy/cms-gateway/source/credentials";
import { contentMongo } from "../../../content/mongo";
import {
    credentialIdentity as identity,
    credentialClock,
    credentialCrypto,
    FORWARD_SECRET,
    RETURN_SECRET,
} from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Source credential storage", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("encrypted scoped keys reopen through native selectors; references are immutable and revoked keys cannot reactivate", async () => {
        const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
        try {
            const store = new MongoSourceCredentialStore(db, credentialCrypto(db), credentialClock);
            await store.init();
            const state = await store.create({ identity, secret: FORWARD_SECRET });
            expect(state).toMatchObject({
                format: "ulvia-source-credential/v1",
                identity,
                revision: 1,
                status: "active",
                keyId: sourceCredentialKeyId("forward", FORWARD_SECRET),
            });
            expect(Object.hasOwn(state, "secret")).toBe(false);
            const persisted = await db.collection("cms_source_credentials").findOne({});
            expect(JSON.stringify(persisted)).not.toContain(FORWARD_SECRET);
            const restored = new MongoSourceCredentialStore(db, credentialCrypto(db), credentialClock);
            expect(await restored.read(identity)).toEqual({ ...state, secret: FORWARD_SECRET });
            expect(await restored.findByKeyId("forward", state.keyId)).toEqual({ ...state, secret: FORWARD_SECRET });
            expect(await restored.activeStateByKeyId("forward", state.keyId)).toEqual(state);
            expect(await store.create({ identity, secret: FORWARD_SECRET })).toEqual(state);
            await expect(store.create({ identity, secret: RETURN_SECRET })).rejects.toThrow("immutable");
            expect(await restored.read({ ...identity, instanceId: "foreign-cms" })).toBeNull();
            expect(await restored.read({ ...identity, sourceId: "example/another-source" })).toBeNull();
            const revoked = await restored.revoke(identity, 1);
            expect(revoked).toMatchObject({ revision: 2, status: "revoked" });
            expect(await restored.revoke(identity, 1)).toEqual(revoked);
            expect(await restored.findByKeyId("forward", state.keyId)).toBeNull();
            expect(await restored.read(identity)).toBeNull();
            expect(await restored.activeStateByKeyId("forward", state.keyId)).toBeNull();
            expect(await restored.state(identity)).toEqual(revoked);
            expect((await db.collection("cms_source_credentials").findOne({}))?.payload).toBeUndefined();
            await expect(store.create({ identity, secret: FORWARD_SECRET })).rejects.toThrow("cannot reactivate");
            expect(await db.collection("cms_source_credentials").countDocuments()).toBe(1);
        } finally {
            await db.dropDatabase();
        }
    });

    test("concurrent creation admits one immutable value and rejects secret reuse across Sources, tenants and directions", async () => {
        const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
        try {
            const store = new MongoSourceCredentialStore(db, credentialCrypto(db), credentialClock);
            await store.init();
            const values = await Promise.all(
                Array.from({ length: 12 }, () => store.create({ identity, secret: FORWARD_SECRET })),
            );
            expect(values.every((value) => value.keyId === values[0]!.keyId && value.revision === 1)).toBe(true);
            for (const changed of [
                { ...identity, instanceId: "foreign-cms" },
                { ...identity, siteId: "another-site" },
                { ...identity, sourceId: "example/another-source" },
                { ...identity, installationId: "another-installation" },
                { ...identity, direction: "return" as const, credentialRef: "${SOURCE_NOTES_RETURN_1}" },
            ]) {
                await expect(store.create({ identity: changed, secret: FORWARD_SECRET })).rejects.toThrow(
                    "already owned",
                );
            }
            const returning = { ...identity, direction: "return" as const, credentialRef: "${SOURCE_NOTES_RETURN_1}" };
            const reverse = await store.create({ identity: returning, secret: RETURN_SECRET });
            expect(reverse.keyId).toBe(sourceCredentialFingerprint(RETURN_SECRET));
            expect(await store.findByKeyId("return", reverse.keyId)).toHaveProperty("secret", RETURN_SECRET);
            await store.revoke(identity, 1);
            expect(await store.read(returning)).toHaveProperty("secret", RETURN_SECRET);
            await expect(
                store.create({
                    identity: { ...identity, credentialRef: "${SOURCE_NOTES_FORWARD_2}" },
                    secret: FORWARD_SECRET,
                }),
            ).rejects.toThrow("already owned");
            expect(await db.collection("cms_source_credentials").countDocuments()).toBe(2);
        } finally {
            await db.dropDatabase();
        }
    });

    test("revocation during decryption invalidates the returned material rather than authenticating with a stale key", async () => {
        const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
        try {
            const crypto = credentialCrypto(db);
            const store = new MongoSourceCredentialStore(db, crypto, credentialClock);
            await store.init();
            await store.create({ identity, secret: FORWARD_SECRET });
            let revoked = false;
            const racing = new MongoSourceCredentialStore(
                db,
                {
                    encrypt: crypto.encrypt.bind(crypto),
                    decrypt: async (...args) => {
                        const raw = await crypto.decrypt(...args);
                        if (!revoked) {
                            revoked = true;
                            await store.revoke(identity, 1);
                        }
                        return raw;
                    },
                },
                credentialClock,
            );
            expect(await racing.findByKeyId("forward", sourceCredentialKeyId("forward", FORWARD_SECRET))).toBeNull();
            expect(await racing.state(identity)).toHaveProperty("status", "revoked");
        } finally {
            await db.dropDatabase();
        }
    });
});

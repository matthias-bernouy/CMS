import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import type { CommandStartedEvent, CommandSucceededEvent } from "mongodb";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { sourceCredentialKeyId } from "@bernouy/cms-gateway/source/credentials";
import { contentMongo } from "../../../content/mongo";
import {
    credentialIdentity as identity,
    credentialClock,
    credentialCrypto,
    FORWARD_SECRET,
    RETURN_SECRET,
} from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "native Source credential read boundaries",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);

        test("invalid input refuses before Mongo/encryption and creation captures mutable input before its first await", async () => {
            const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
            try {
                const crypto = credentialCrypto(db);
                let encryptions = 0;
                const store = new MongoSourceCredentialStore(
                    db,
                    {
                        ...crypto,
                        encrypt: async (...args) => {
                            encryptions++;
                            return crypto.encrypt(...args);
                        },
                        decrypt: crypto.decrypt.bind(crypto),
                    },
                    credentialClock,
                );
                await store.init();
                const calls: string[] = [];
                const started = (event: CommandStartedEvent) => {
                    if (event.command.$db === db.databaseName) {
                        calls.push(event.commandName);
                    }
                };
                mongo.client.on("commandStarted", started);
                try {
                    for (const patch of [
                        { instanceId: "" },
                        { sourceId: "foreign" },
                        { direction: "reverse" },
                        { credentialRef: "${lowercase}" },
                        { providerId: "legacy" },
                    ]) {
                        await expect(
                            store.create({ identity: { ...identity, ...patch }, secret: FORWARD_SECRET } as never),
                        ).rejects.toThrow();
                    }
                    await expect(store.create({ identity, secret: "short" })).rejects.toThrow();
                    await expect(store.findByKeyId("return", "unknown")).rejects.toThrow();
                    await expect(store.revoke(identity, 0)).rejects.toThrow();
                    let evaluated = false;
                    await expect(
                        store.create({
                            identity,
                            get secret() {
                                evaluated = true;
                                return FORWARD_SECRET;
                            },
                        }),
                    ).rejects.toThrow();
                    expect(evaluated).toBe(false);
                    expect(calls).toEqual([]);
                    expect(encryptions).toBe(0);
                } finally {
                    mongo.client.off("commandStarted", started);
                }
                const input = { identity: { ...identity }, secret: FORWARD_SECRET };
                const creating = store.create(input);
                Object.assign(input.identity, { instanceId: "changed-after-call" });
                input.secret = RETURN_SECRET;
                expect(await creating).toHaveProperty("identity", identity);
                expect(await store.read(identity)).toHaveProperty("secret", FORWARD_SECRET);
                expect(await store.read(input.identity)).toBeNull();
            } finally {
                await db.dropDatabase();
            }
        });

        test("material uses three fenced bounded reads; active metadata uses one read without ciphertext or unrelated fields", async () => {
            const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
            try {
                const store = new MongoSourceCredentialStore(db, credentialCrypto(db), credentialClock);
                await store.init();
                await store.create({ identity, secret: FORWARD_SECRET });
                await db.collection("cms_source_credentials").updateOne(
                    {},
                    {
                        $set: {
                            unused: "x".repeat(4 * 1024 * 1024),
                            "payload.unused": "x".repeat(4 * 1024 * 1024),
                        },
                    },
                );
                const calls: string[] = [];
                const replies: Record<string, unknown>[] = [];
                const started = (event: CommandStartedEvent) => {
                    if (
                        event.command.$db === db.databaseName &&
                        (event.command.find === "cms_source_credentials" ||
                            event.command.aggregate === "cms_source_credentials")
                    ) {
                        calls.push(event.commandName);
                    }
                };
                const succeeded = (event: CommandSucceededEvent) => {
                    if (event.reply.cursor?.ns === `${db.databaseName}.cms_source_credentials`) {
                        replies.push(...event.reply.cursor.firstBatch);
                    }
                };
                mongo.client.on("commandStarted", started);
                mongo.client.on("commandSucceeded", succeeded);
                try {
                    expect(
                        await store.findByKeyId("forward", sourceCredentialKeyId("forward", FORWARD_SECRET)),
                    ).toHaveProperty("secret", FORWARD_SECRET);
                    expect(calls).toEqual(["aggregate", "find", "aggregate"]);
                    expect(Buffer.byteLength(JSON.stringify(replies))).toBeLessThan(8192);
                    expect(JSON.stringify(replies)).not.toContain("unused");
                    calls.length = 0;
                    replies.length = 0;
                    const state = await store.activeStateByKeyId(
                        "forward",
                        sourceCredentialKeyId("forward", FORWARD_SECRET),
                    );
                    expect(state).toHaveProperty("status", "active");
                    expect(calls).toEqual(["aggregate"]);
                    expect(Object.hasOwn(replies[0]!, "payload")).toBe(false);
                    expect(Object.hasOwn(state!, "secret")).toBe(false);
                } finally {
                    mongo.client.off("commandStarted", started);
                    mongo.client.off("commandSucceeded", succeeded);
                }
            } finally {
                await db.dropDatabase();
            }
        });

        test("missing DEKs refuse reads and repeated creation without recreating keys over existing encrypted state", async () => {
            const db = mongo.client.db(`source_keys_${crypto.randomUUID()}`);
            try {
                const store = new MongoSourceCredentialStore(db, credentialCrypto(db), credentialClock);
                await store.init();
                await store.create({ identity, secret: FORWARD_SECRET });
                const before = await db.collection("cms_source_credentials").findOne({});
                await db.collection("source_credential_deks").deleteMany({});
                const restored = new MongoSourceCredentialStore(db, credentialCrypto(db), credentialClock);
                await restored.init();
                await expect(restored.read(identity)).rejects.toThrow();
                await expect(restored.create({ identity, secret: FORWARD_SECRET })).rejects.toThrow();
                expect(await db.collection("source_credential_deks").countDocuments()).toBe(0);
                expect(await db.collection("cms_source_credentials").findOne({})).toEqual(before);
            } finally {
                await db.dropDatabase();
            }
        });
    },
);

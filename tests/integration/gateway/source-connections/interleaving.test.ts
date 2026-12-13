import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import type { Db, CommandStartedEvent } from "mongodb";
import { MongoSourceReturnConnectionStorage } from "@bernouy/cms-gateway/source/connections/mongo";
import { SourceReturnConnections } from "@bernouy/cms-gateway/source/connections";
import { contentMongo } from "../../content/mongo";
import { mongoConnections, configuration, owner } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native return-channel read fences", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("rotation between header/body reads retries against the actual new encrypted record", async () => {
        const db = mongo.client.db(`source_return_race_${crypto.randomUUID()}`);
        try {
            const f = mongoConnections(db);
            await f.connections.configure(configuration());
            let rotated = false;
            const guarded = new Proxy(db, {
                get(target, property) {
                    if (property === "collection") {
                        return (name: string) => {
                            const collection = target.collection(name);
                            return new Proxy(collection, {
                                get(records, key) {
                                    if (key === "findOne" && name === "cms_source_return_connections") {
                                        return async (...args: Parameters<typeof collection.findOne>) => {
                                            if (!rotated) {
                                                rotated = true;
                                                await f.connections.configure(configuration(2));
                                            }
                                            return collection.findOne(...args);
                                        };
                                    }
                                    const value = Reflect.get(records, key);
                                    return typeof value === "function" ? value.bind(records) : value;
                                },
                            });
                        };
                    }
                    const value = Reflect.get(target, property);
                    return typeof value === "function" ? value.bind(target) : value;
                },
            }) as Db;
            const storage = new MongoSourceReturnConnectionStorage(guarded, f.crypto, owner);
            const service = new SourceReturnConnections({ owner, storage });
            expect((await service.get("same-opaque-id"))?.generation).toBe(2);
            expect(rotated).toBe(true);
            expect((await f.connections.get("same-opaque-id"))?.generation).toBe(2);
        } finally {
            await db.dropDatabase();
        }
    });

    test("invalid keys and foreign plaintext refuse before Mongo or key creation; stale absent CAS never recreates a missing DEK", async () => {
        const db = mongo.client.db(`src_return_invalid_${crypto.randomUUID()}`);
        try {
            const f = mongoConnections(db);
            await f.connections.configure(configuration());
            const record = (await db.collection("cms_source_return_connections").findOne({}))!;
            const raw = (await f.storage.get(record.key))!;
            const foreign = JSON.parse(raw);
            foreign.owner.siteId = "another-site";
            const commands: string[] = [];
            const started = (event: CommandStartedEvent) => {
                if (event.command.$db === db.databaseName) {
                    commands.push(event.commandName);
                }
            };
            mongo.client.on("commandStarted", started);
            try {
                await expect(f.storage.get("PROVIDER_CONNECTION_OLD")).rejects.toThrow();
                await expect(f.storage.get([record.key] as never)).rejects.toThrow();
                await expect(f.storage.compareAndSet("invalid", null, raw)).rejects.toThrow();
                await expect(f.storage.compareAndSet(record.key, null, JSON.stringify(foreign))).rejects.toThrow();
                await expect(f.storage.compareAndSet(record.key, "invalid expected state", raw)).rejects.toThrow();
                expect(commands).toEqual([]);
            } finally {
                mongo.client.off("commandStarted", started);
            }
            await db.collection("source_return_deks").deleteMany({});
            const restored = mongoConnections(db);
            await expect(restored.storage.compareAndSet(record.key, null, raw)).rejects.toThrow("no DEK");
            expect(await db.collection("source_return_deks").countDocuments()).toBe(0);
            expect(await db.collection("cms_source_return_connections").findOne({})).toEqual(record);
        } finally {
            await db.dropDatabase();
        }
    });
});

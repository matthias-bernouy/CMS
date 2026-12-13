import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import type { CommandStartedEvent, CommandSucceededEvent } from "mongodb";
import { Decimal128 } from "mongodb";
import { contentMongo } from "../../content/mongo";
import { mongoConnections, configuration } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "native encrypted return-channel read bounds",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);

        test("warm reads transfer one bounded ciphertext after one metadata projection, ignoring large unrelated fields", async () => {
            const db = mongo.client.db(`source_return_bounds_${crypto.randomUUID()}`);
            try {
                const f = mongoConnections(db);
                await f.connections.configure(configuration());
                const documents = db.collection("cms_source_return_connections");
                const row = (await documents.findOne({}))!;
                await documents.updateOne(
                    { _id: row._id },
                    {
                        $set: {
                            unrelated: "x".repeat(4 * 1024 * 1024),
                            "payload.unrelated": "y".repeat(4 * 1024 * 1024),
                        },
                    },
                );
                const operations: string[] = [];
                const ids = new Set<number>();
                let loaded = 0;
                const started = (event: CommandStartedEvent) => {
                    if (event.command.$db === db.databaseName) {
                        operations.push(event.commandName);
                        ids.add(event.requestId);
                    }
                };
                const succeeded = (event: CommandSucceededEvent) => {
                    if (ids.has(event.requestId)) {
                        loaded += Buffer.byteLength(JSON.stringify(event.reply));
                    }
                };
                mongo.client.on("commandStarted", started);
                mongo.client.on("commandSucceeded", succeeded);
                try {
                    expect((await f.connections.get("same-opaque-id"))?.token).toBe(configuration().token);
                    expect(operations).toEqual(["aggregate", "find"]);
                    expect(loaded).toBeLessThan(2 * row.bytes + 4096);
                    operations.length = 0;
                    await f.connections.configure(configuration(2));
                    expect(operations).toEqual(["aggregate", "find", "aggregate", "find", "update"]);
                } finally {
                    mongo.client.off("commandStarted", started);
                    mongo.client.off("commandSucceeded", succeeded);
                }
            } finally {
                await db.dropDatabase();
            }
        });

        test("partial headers, decimal counters, oversized ciphertext and tampering refuse without repair", async () => {
            const db = mongo.client.db(`src_return_corrupt_${crypto.randomUUID()}`);
            try {
                const f = mongoConnections(db);
                await f.connections.configure(configuration());
                const documents = db.collection("cms_source_return_connections");
                const good = (await documents.findOne({}))!;
                const invalid = ["format", "scope", "key", "revision", "valueHash", "bytes", "payload"].map((field) => {
                    const changed = { ...good };
                    delete changed[field];
                    return changed;
                });
                invalid.push(
                    { ...good, revision: Decimal128.fromString("1") },
                    { ...good, bytes: 8193 },
                    { ...good, payload: { ...good.payload, ciphertext: Buffer.alloc(8192 + 17) } },
                    { ...good, payload: { ...good.payload, iv: Buffer.alloc(13) } },
                    { ...good, valueHash: `sha256:${"f".repeat(64)}` },
                    { ...good, valueHash: [good.valueHash] },
                );
                for (const bad of invalid) {
                    await documents.replaceOne({ _id: good._id }, bad);
                    const before = await documents.findOne({ _id: good._id });
                    await expect(f.connections.get("same-opaque-id")).rejects.toThrow();
                    await expect(f.connections.configure(configuration(2))).rejects.toThrow();
                    await expect(f.connections.revoke("same-opaque-id", 1)).rejects.toThrow();
                    expect(await documents.findOne({ _id: good._id })).toEqual(before);
                }
                await documents.replaceOne({ _id: good._id }, good);
                await f.connections.configure({ ...configuration(), installationId: "another-installation" });
                const other = (await documents.findOne({ _id: { $ne: good._id } }))!;
                const swapped = { ...other, payload: good.payload, bytes: good.bytes, valueHash: good.valueHash };
                await documents.replaceOne({ _id: other._id }, swapped);
                await expect(f.connections.get("another-installation")).rejects.toThrow();
                expect(await documents.findOne({ _id: other._id })).toEqual(swapped);
            } finally {
                await db.dropDatabase();
            }
        });
    },
);

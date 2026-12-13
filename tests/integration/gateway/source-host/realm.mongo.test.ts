import { expect, test } from "bun:test";
import type { CommandStartedEvent, CommandSucceededEvent } from "mongodb";
import { contentMongo } from "../../content/mongo";
import { MongoSourceInstanceReader } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/authentication/sources/registry";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "live realm authority projects bounded current metadata on the primary without loading plans or repairing malformed headers",
    async () => {
        const mongo = await contentMongo();
        const db = mongo.client.db(`source_realm_${crypto.randomUUID()}`, {
            readPreference: "secondary",
            readConcern: { level: "local" },
        });
        const rows = db.collection("ulvia_provider_instances", { readPreference: "primary" });
        const id = "instance:realm-test";
        try {
            await rows.insertOne({
                id,
                status: "ready",
                revision: 1,
                storageKey: "a".repeat(32),
                unrelatedNoise: "x".repeat(8 * 1024 * 1024),
                systemPlan: "x".repeat(2 * 1024 * 1024),
            });
            const reader = new MongoSourceInstanceReader(db);
            let reads = 0;
            let loaded = 0;
            const start = (event: CommandStartedEvent) => {
                if (
                    event.databaseName === db.databaseName &&
                    event.commandName === "aggregate" &&
                    event.command.pipeline.some(
                        (stage: { $project?: { valid?: unknown } }) => stage.$project?.valid !== undefined,
                    )
                ) {
                    reads++;
                    expect(event.command.readConcern).toEqual({ level: "majority" });
                    expect(event.command.$readPreference?.mode ?? "primary").toBe("primary");
                }
            };
            const success = (event: CommandSucceededEvent) => {
                if (event.commandName === "aggregate") {
                    loaded = Math.max(loaded, Buffer.byteLength(JSON.stringify(event.reply.cursor?.firstBatch ?? [])));
                }
            };
            mongo.client.on("commandStarted", start);
            mongo.client.on("commandSucceeded", success);
            try {
                expect(await reader.current(id)).toEqual({
                    id,
                    status: "ready",
                    revision: 1,
                    storageKey: "a".repeat(32),
                });
                expect(reads).toBe(1);
                expect(loaded).toBeLessThan(512);
                await expect(reader.get(id)).rejects.toThrow("METADATA_BOUND");
                expect(loaded).toBeLessThan(512);
                await rows.updateOne({ id }, { $set: { status: "disabled" } });
                expect((await reader.current(id))?.status).toBe("disabled");
                for (const changes of [
                    { revision: 0 },
                    { revision: 1, storageKey: ["a".repeat(32)] },
                    { storageKey: "x".repeat(2 * 1024 * 1024) },
                ]) {
                    await rows.updateOne({ id }, { $set: changes });
                    await expect(reader.current(id)).rejects.toThrow("METADATA_BOUND");
                    expect(loaded).toBeLessThan(512);
                }
                expect(await reader.current("instance:foreign")).toBeNull();
                expect(await rows.countDocuments({ id, revision: 1, status: "disabled" })).toBe(1);
            } finally {
                mongo.client.off("commandStarted", start);
                mongo.client.off("commandSucceeded", success);
            }
        } finally {
            await db.dropDatabase();
            await mongo.close();
        }
    },
    30_000,
);

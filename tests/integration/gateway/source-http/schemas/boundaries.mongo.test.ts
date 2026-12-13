import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import type { CommandStartedEvent, CommandSucceededEvent } from "mongodb";
import { MongoSourceSchemaVersions } from "@bernouy/cms-gateway/source/schema/mongo";
import { MongoSchemaVersions } from "@bernouy/cms-gateway/provider/schema-mongo";
import { contentMongo } from "../../../content/mongo";
import { descriptor, schemaSeal, sealScope } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native schema persistence boundaries", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("foreign or malformed authority metadata refuses before Mongo; independent identity dimensions retain separate seals", async () => {
        const db = mongo.client.db(`source_schema_${crypto.randomUUID()}`);
        try {
            const scope = { ...sealScope };
            const store = new MongoSourceSchemaVersions(db, scope);
            Object.assign(scope, { instanceId: "changed-after-construction" });
            const value = schemaSeal();
            const calls: string[] = [];
            const started = (event: CommandStartedEvent) => {
                if (event.command.$db === db.databaseName) {
                    calls.push(event.commandName);
                }
            };
            mongo.client.on("commandStarted", started);
            try {
                for (const patch of [
                    { instanceId: "foreign-cms" },
                    { siteId: "foreign-site" },
                    { token: "private" },
                    { target: { ...value.target, owner: { ...value.target.owner, digest: "unverified" } } },
                    { descriptor: { ...value.descriptor, resourceId: "" } },
                    { descriptor: { ...value.descriptor, version: "x".repeat(129) } },
                    { descriptor: { ...value.descriptor, digest: "unverified" } },
                    { actor: { kind: "source", source: value.target.source } },
                ]) {
                    await expect(store.seal({ ...value, ...patch } as never)).rejects.toThrow();
                }
                let evaluated = false;
                await expect(
                    store.seal({
                        ...value,
                        actor: {
                            kind: "user",
                            get subjectId() {
                                evaluated = true;
                                return "private";
                            },
                        },
                    }),
                ).rejects.toThrow();
                expect(evaluated).toBe(false);
                expect(calls).toEqual([]);
            } finally {
                mongo.client.off("commandStarted", started);
            }
            await store.seal(value);
            for (const target of [
                { ...value.target, authorityId: "example/another-authority" },
                { ...value.target, installationId: "another-installation" },
                { ...value.target, owner: { ...value.target.owner, sourceId: "example/another-api" } },
                { ...value.target, capabilityId: "another.describe" },
            ]) {
                await store.seal({ ...value, target, descriptor: descriptor(true) });
            }
            for (const identity of [
                { ...sealScope, instanceId: "independent-cms" },
                { ...sealScope, siteId: "independent-site" },
            ]) {
                await new MongoSourceSchemaVersions(db, identity).seal({
                    ...value,
                    ...identity,
                    descriptor: descriptor(true),
                });
            }
            await store.seal({ ...value, descriptor: { ...descriptor(true), resourceId: "another-resource" } });
            await store.seal({ ...value, descriptor: { ...descriptor(true), version: "2" } });
            expect(await db.collection("schema_versions").countDocuments()).toBe(9);
        } finally {
            await db.dropDatabase();
        }
    });

    test("duplicate validation reads only the captured checksum and refuses malformed persisted checksums without repair", async () => {
        const db = mongo.client.db(`source_schema_${crypto.randomUUID()}`);
        try {
            const store = new MongoSourceSchemaVersions(db, sealScope);
            const value = schemaSeal();
            await store.seal(value);
            await db.collection("schema_versions").updateOne({}, { $set: { unused: "x".repeat(4 * 1024 * 1024) } });
            const calls: CommandStartedEvent[] = [];
            const replies: unknown[] = [];
            const started = (event: CommandStartedEvent) => {
                if (event.command.$db === db.databaseName) {
                    calls.push(event);
                }
            };
            const succeeded = (event: CommandSucceededEvent) => {
                if (event.commandName === "find" && event.reply.cursor?.ns === `${db.databaseName}.schema_versions`) {
                    replies.push(...event.reply.cursor.firstBatch);
                }
            };
            mongo.client.on("commandStarted", started);
            mongo.client.on("commandSucceeded", succeeded);
            try {
                await store.seal(value);
                expect(calls.map(({ commandName }) => commandName)).toEqual(["insert", "find"]);
                expect(calls[1]!.command.projection).toEqual({ _id: 0, digest: 1 });
                expect(replies).toEqual([{ digest: value.descriptor.digest }]);
                expect(Buffer.byteLength(JSON.stringify(replies))).toBeLessThan(100);
            } finally {
                mongo.client.off("commandStarted", started);
                mongo.client.off("commandSucceeded", succeeded);
            }
            for (const digest of [[value.descriptor.digest], "x".repeat(4 * 1024 * 1024), null]) {
                await db.collection("schema_versions").updateOne({}, { $set: { digest } });
                await expect(store.seal(value)).rejects.toHaveProperty("code", "SCHEMA_VERSION_CONFLICT");
                expect((await db.collection("schema_versions").findOne({}))?.digest).toEqual(digest);
            }
        } finally {
            await db.dropDatabase();
        }
    });

    test("the shared v1 store cannot accept a conflicting checksum changed during its insert await", async () => {
        const db = mongo.client.db(`source_schema_${crypto.randomUUID()}`);
        try {
            const value = schemaSeal();
            const scope = {
                ...sealScope,
                providerId: value.target.authorityId,
                installationId: value.target.installationId,
                contractId: value.target.owner.sourceId,
                resolverId: value.target.capabilityId,
            };
            const store = new MongoSchemaVersions(db);
            await store.seal(scope, value.descriptor);
            const changed = descriptor(true);
            let mutated = false;
            const started = (event: CommandStartedEvent) => {
                if (event.command.$db === db.databaseName && event.commandName === "insert") {
                    Object.assign(changed, { digest: value.descriptor.digest });
                    mutated = true;
                }
            };
            mongo.client.on("commandStarted", started);
            try {
                await expect(store.seal(scope, changed)).rejects.toHaveProperty("code", "SCHEMA_VERSION_CONFLICT");
            } finally {
                mongo.client.off("commandStarted", started);
            }
            expect(mutated).toBe(true);
            expect(await db.collection("schema_versions").countDocuments()).toBe(1);
        } finally {
            await db.dropDatabase();
        }
    });
});

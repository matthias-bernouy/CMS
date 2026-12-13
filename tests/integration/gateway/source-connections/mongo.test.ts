import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { mongoConnections, configuration, owner } from "./fixture";
import type { CommandStartedEvent } from "mongodb";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "native encrypted Mongo Source return channels",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);

        test("encrypted channels survive store/crypto reconstruction, rotate atomically and revoke terminally", async () => {
            const db = mongo.client.db(`source_returns_${crypto.randomUUID()}`);
            try {
                const first = mongoConnections(db);
                await first.connections.configure(configuration());
                const documents = db.collection("cms_source_return_connections");
                const stored = await documents.findOne({});
                expect(stored?.format).toBe("ulvia-source-return-record/v1");
                expect(JSON.stringify(stored)).not.toContain(configuration().token);
                expect(JSON.stringify(stored)).not.toContain(configuration().gatewayOrigin);
                const reopened = mongoConnections(db);
                expect((await reopened.connections.get("same-opaque-id"))?.token).toBe(configuration().token);
                const attempts = await Promise.allSettled(
                    Array.from({ length: 16 }, (_, index) =>
                        reopened.connections.configure({
                            ...configuration(2),
                            token: `competing-${index}-${"y".repeat(48)}`,
                        }),
                    ),
                );
                expect(attempts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
                expect((await first.connections.get("same-opaque-id"))?.generation).toBe(2);
                await expect(first.connections.configure(configuration())).rejects.toThrow("revision conflict");
                await reopened.connections.revoke("same-opaque-id", 2);
                expect(await first.connections.get("same-opaque-id")).toBeNull();
                const key = (await documents.findOne({}))!.key;
                expect(await reopened.storage.get(key)).not.toContain("token");
                await expect(reopened.connections.configure(configuration(4))).rejects.toThrow("revision conflict");
                expect(await documents.countDocuments()).toBe(1);
            } finally {
                await db.dropDatabase();
            }
        });

        test("CMS/site/Source/account realms isolate identical installation IDs and absent reads never create encryption keys", async () => {
            const db = mongo.client.db(`source_return_scopes_${crypto.randomUUID()}`);
            try {
                const scopes = [
                    owner,
                    { ...owner, instanceId: "cms-b" },
                    { ...owner, siteId: "site-b" },
                    { ...owner, source: { ...owner.source, sourceId: "example/other" } },
                    { ...owner, accountId: "account-b" },
                ];
                const sharedCrypto = mongoConnections(db).crypto;
                const queries: string[] = [];
                const started = (event: CommandStartedEvent) => {
                    if (event.command.$db === db.databaseName) {
                        queries.push(event.commandName);
                    }
                };
                for (const [index, scope] of scopes.entries()) {
                    const f = mongoConnections(db, scope, sharedCrypto);
                    expect(await f.connections.get("same-opaque-id")).toBeNull();
                    await f.connections.configure({ ...configuration(), token: `scope-${index}-${"z".repeat(48)}` });
                    expect((await f.connections.get("same-opaque-id"))?.owner).toEqual(scope);
                }
                expect(await db.collection("cms_source_return_connections").countDocuments()).toBe(5);
                expect(await db.collection("source_return_deks").countDocuments()).toBe(5);
                const unused = mongoConnections(db, { ...owner, instanceId: "unconfigured-cms" }, sharedCrypto);
                mongo.client.on("commandStarted", started);
                try {
                    expect(await unused.connections.get("same-opaque-id")).toBeNull();
                    expect(queries).toEqual(["aggregate"]);
                } finally {
                    mongo.client.off("commandStarted", started);
                }
                expect(await db.collection("source_return_deks").countDocuments()).toBe(5);
            } finally {
                await db.dropDatabase();
            }
        });
    },
);

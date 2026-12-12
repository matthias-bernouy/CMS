import { describe, expect, test } from "bun:test";
import type { CommandStartedEvent, CommandSucceededEvent } from "mongodb";
import { sourceInstallationDocument } from "repository/repository/sources/runtime/core/documents";
import { installationRecord } from "repository/repository/sources/runtime/core/state";
import { nativeMongoFixture } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Source Mongo read bounds", () => {
    const fixture = nativeMongoFixture();

    test("two reads per page, limit+1 headers, bounded bodies and query-fenced cursors", async () => {
        const f = await fixture();
        for (const id of ["three", "one", "two"]) {
            await f.store.approve({ ...f.command, candidate: { ...f.command.candidate, id } });
        }
        const queries: Record<string, any>[] = [];
        const documents: Record<string, any>[] = [];
        const requests = new Set<number>();
        const started = (event: CommandStartedEvent) => {
            if (event.command.find === "cms_source_installations" && event.command.$db === f.db.databaseName) {
                queries.push(event.command);
                requests.add(event.requestId);
            }
        };
        const succeeded = (event: CommandSucceededEvent) => {
            if (requests.has(event.requestId)) {
                documents.push(...(event.reply.cursor?.firstBatch ?? []));
            }
        };
        f.client.on("commandStarted", started);
        f.client.on("commandSucceeded", succeeded);
        try {
            const first = await f.store.page({ limit: 1 });
            expect(first.items.map((row) => row.installation.id)).toEqual(["one"]);
            expect(queries).toHaveLength(2);
            expect(queries[0]!.limit).toBe(2);
            expect(queries[0]!.projection.canonicalJson).toBeUndefined();
            expect(queries[1]!.limit).toBe(1);
            expect(queries[1]!.projection.canonicalJson).toBe(1);
            expect(queries[1]!.filter.$expr).toEqual({ $eq: [{ $strLenBytes: "$canonicalJson" }, "$bytes"] });
            expect(documents.filter((row) => "canonicalJson" in row)).toHaveLength(1);
            queries.length = 0;
            documents.length = 0;
            const rest = await f.store.page({ limit: 100, after: first.nextCursor! });
            expect(rest.items.map((row) => row.installation.id)).toEqual(["three", "two"]);
            expect(queries).toHaveLength(2);
            expect(documents.filter((row) => "canonicalJson" in row)).toHaveLength(2);
            queries.length = 0;
            await expect(
                f.store.page({ limit: 1, sourceId: "example/other", after: first.nextCursor! }),
            ).rejects.toThrow();
            expect(queries).toHaveLength(0);
        } finally {
            f.client.off("commandStarted", started);
            f.client.off("commandSucceeded", succeeded);
            await f.db.dropDatabase();
        }
    });

    test("oversized page refuses before body hydration; bounded pages ignore unrecognized database fields", async () => {
        const f = await fixture();
        const collection = f.db.collection("cms_source_installations");
        for (let index = 0; index < 20; index++) {
            await collection.insertOne({
                ...(await sourceInstallationDocument(
                    await installationRecord(
                        {
                            ...f.installation,
                            id: `row-${index.toString().padStart(2, "0")}`,
                            configuration: { payload: "x".repeat(470_000) },
                        },
                        1,
                    ),
                )),
                ignored: "x".repeat(1024 * 1024),
            });
        }
        const bodies: Record<string, any>[] = [];
        const queries: Record<string, any>[] = [];
        const requests = new Set<number>();
        const started = (event: CommandStartedEvent) => {
            if (event.command.find === "cms_source_installations" && event.command.$db === f.db.databaseName) {
                queries.push(event.command);
                requests.add(event.requestId);
            }
        };
        const succeeded = (event: CommandSucceededEvent) => {
            if (requests.has(event.requestId)) {
                bodies.push(...(event.reply.cursor?.firstBatch ?? []));
            }
        };
        f.client.on("commandStarted", started);
        f.client.on("commandSucceeded", succeeded);
        try {
            await expect(f.store.page({ limit: 100 })).rejects.toThrow("8 MiB");
            expect(queries).toHaveLength(1);
            expect(bodies.every((body) => !body.canonicalJson && !body.ignored)).toBe(true);
            queries.length = 0;
            bodies.length = 0;
            expect((await f.store.page({ limit: 8 })).items).toHaveLength(8);
            expect(queries).toHaveLength(2);
            expect(bodies.every((body) => !body.ignored)).toBe(true);
            expect(bodies.reduce((sum, body) => sum + Buffer.byteLength(body.canonicalJson ?? ""), 0)).toBeLessThan(
                8 * 1024 * 1024,
            );
            const row = await collection.findOne({ installationId: "row-00" });
            await collection.updateOne(
                { _id: row!._id },
                { $set: { canonicalJson: "x".repeat(2 * 1024 * 1024), bytes: 1 } },
            );
            queries.length = 0;
            bodies.length = 0;
            await expect(f.store.get({ ...f.reference, installationId: "row-00" })).rejects.toThrow(
                "CHANGED_OR_CORRUPT",
            );
            expect(queries).toHaveLength(6);
            expect(bodies.every((body) => !body.canonicalJson)).toBe(true);
            await expect(f.store.page({ limit: 1 })).rejects.toThrow("CHANGED_OR_CORRUPT");
            expect(await collection.countDocuments()).toBe(20);
        } finally {
            f.client.off("commandStarted", started);
            f.client.off("commandSucceeded", succeeded);
            await f.db.dropDatabase();
        }
    }, 30_000);
});

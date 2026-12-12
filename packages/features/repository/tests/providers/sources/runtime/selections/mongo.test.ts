import { describe, expect, test } from "bun:test";
import type { CommandStartedEvent, CommandSucceededEvent } from "mongodb";
import { MongoSourceSelectionStore } from "@bernouy/repository/sources/runtime/mongo";
import { CatalogueSourceSelectionDependencies } from "@bernouy/repository/sources/runtime";
import { nativeMongoFixture } from "../installations/mongo/fixture";
import { selectionLifecycle } from "./lifecycle";
import { grants } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Source Mongo selections", () => {
    const fixture = nativeMongoFixture();
    const setup = async () => {
        const f = await fixture();
        await f.store.approve(f.command);
        const selections = [{ ...f.scope, ...f.report.source, installationId: f.installation.id }];
        const dependencies = new CatalogueSourceSelectionDependencies(f.catalogue, f.store);
        return {
            ...f,
            selections,
            dependencies,
            selectionStore: new MongoSourceSelectionStore(f.db, f.scope, dependencies, f.clock),
        };
    };

    test("explicit selection state, grants, CAS, restart and cross-instance isolation on Mongo", async () => {
        const f = await setup();
        try {
            await selectionLifecycle(f.selectionStore, f);
            const restarted = new MongoSourceSelectionStore(f.db, f.scope, f.dependencies, f.clock);
            expect(await restarted.get(f.scope)).toEqual(await f.selectionStore.get(f.scope));
            const races = await Promise.allSettled([
                restarted.replace(f.scope, [], 3, grants),
                f.selectionStore.replace(f.scope, [], 3, grants),
            ]);
            expect(races.filter((result) => result.status === "fulfilled")).toHaveLength(1);
            expect((await restarted.get(f.scope))?.revision).toBe(4);
            expect(() => restarted.get({ ...f.scope, instanceId: "foreign" })).toThrow("another instance or site");
            expect(await f.db.collection("cms_source_selections").countDocuments()).toBe(1);
            expect(await f.db.collection("cms_contract_selections").countDocuments()).toBe(0);
        } finally {
            await f.db.dropDatabase();
        }
    });

    test("authority preflight uses one scoped metadata read and selection reads never hydrate oversized bodies", async () => {
        const f = await setup();
        await f.selectionStore.replace(f.scope, f.selections, 0, grants);
        const queries: Record<string, any>[] = [];
        const bodies: Record<string, any>[] = [];
        const requests = new Set<number>();
        const started = (event: CommandStartedEvent) => {
            if (event.command.find && event.command.$db === f.db.databaseName) {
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
            const authority = await f.store.authorityState([f.reference]);
            expect(authority).toHaveLength(1);
            expect(queries).toHaveLength(1);
            expect(queries[0]!.filter.$or).toHaveLength(1);
            expect(queries[0]!.projection.canonicalJson).toBeUndefined();
            expect(bodies.every((body) => !body.canonicalJson)).toBe(true);
            queries.length = 0;
            bodies.length = 0;
            expect((await f.selectionStore.current(f.scope))?.revision).toBe(1);
            expect(queries).toHaveLength(1);
            expect(bodies.every((body) => !body.canonicalJson)).toBe(true);
            queries.length = 0;
            bodies.length = 0;
            await f.selectionStore.get(f.scope);
            expect(queries).toHaveLength(2);
            expect(bodies.filter((body) => body.canonicalJson)).toHaveLength(1);
            const collection = f.db.collection("cms_source_selections");
            const row = await collection.findOne({ instanceId: f.scope.instanceId });
            await collection.updateOne(
                { _id: row!._id },
                { $set: { canonicalJson: "x".repeat(4 * 1024 * 1024), bytes: 1 } },
            );
            queries.length = 0;
            bodies.length = 0;
            await expect(f.selectionStore.get(f.scope)).rejects.toThrow("CHANGED_OR_CORRUPT");
            expect(queries).toHaveLength(6);
            expect(bodies.every((body) => !body.canonicalJson)).toBe(true);
            await collection.updateOne({ _id: row!._id }, { $set: { bytes: 4 * 1024 * 1024 } });
            queries.length = 0;
            await expect(f.selectionStore.get(f.scope)).rejects.toThrow("Corrupt");
            expect(queries).toHaveLength(1);
        } finally {
            f.client.off("commandStarted", started);
            f.client.off("commandSucceeded", succeeded);
            await f.db.dropDatabase();
        }
    });
});

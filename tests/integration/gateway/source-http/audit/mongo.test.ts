import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { MongoSourceCommandAuditStore } from "@bernouy/cms-gateway/source/audit/mongo";
import { SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import type { CommandStartedEvent } from "mongodb";
import {
    auditEvent,
    auditScope,
} from "../../../../../packages/platform/gateway/tests/invocation/sources/audit/fixture";
import { contentMongo } from "../../../content/mongo";
import { nativeHttpJourney } from "../fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Source command Mongo audit", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("signed native HTTP commands persist exact native outcomes with two acknowledged writes and no audit reads", async () => {
        const db = mongo.client.db(`source_audit_${crypto.randomUUID()}`);
        const f = await nativeHttpJourney();
        try {
            const store = new MongoSourceCommandAuditStore(db, f.scope);
            await store.init();
            const writes: CommandStartedEvent[] = [];
            const started = (event: CommandStartedEvent) => {
                if (event.command.$db === db.databaseName) {
                    writes.push(event);
                }
            };
            const gateway = (audit = store) =>
                new SourceCapabilityGateway({
                    scope: f.scope,
                    routes: f.resolver,
                    transport: f.transport,
                    authorize: async () => true,
                    identities: { getOrCreate: async () => "opaque-authority-alias" },
                    commandAudit: audit,
                });
            const request = {
                ...f.scope,
                sourceId: f.pin.sourceId,
                capabilityId: "notes.write",
                actor: { kind: "administrator" as const, subjectId: "current-cms-administrator" },
                input: { text: "after" },
            };
            mongo.client.on("commandStarted", started);
            try {
                expect(await gateway().invoke(request)).toMatchObject({ kind: "success", output: true });
                expect(writes.map(({ commandName }) => commandName)).toEqual(["insert", "insert"]);
                expect(
                    writes.every(
                        ({ command }) => command.writeConcern?.w === "majority" && command.writeConcern?.j === true,
                    ),
                ).toBe(true);
            } finally {
                mongo.client.off("commandStarted", started);
            }
            const events = await db.collection("cms_source_command_audit").find({}).limit(10).toArray();
            expect(events.map(({ event }) => event.stage).sort()).toEqual(["completed", "started"]);
            expect(new Set(events.map(({ event }) => event.requestId)).size).toBe(1);
            for (const { format, event } of events) {
                expect(format).toBe("ulvia-source-command-audit/v1");
                expect(event).toMatchObject({
                    ...f.scope,
                    source: f.pin,
                    requested: f.pin,
                    owner: f.pin,
                    actor: request.actor,
                });
                expect(Object.hasOwn(event, "input")).toBe(false);
                expect(Object.hasOwn(event, "output")).toBe(false);
            }
            expect(f.state().writes).toBe(1);
            expect(await gateway(new MongoSourceCommandAuditStore(db, f.scope)).invoke(request)).toHaveProperty(
                "kind",
                "success",
            );
            expect(await db.collection("cms_source_command_audit").countDocuments()).toBe(4);
            expect(f.state().writes).toBe(2);
        } finally {
            await f.close();
            await db.dropDatabase();
        }
    });

    test("invalid and foreign appends perform no Mongo operation; duplicate event identities never overwrite history", async () => {
        const db = mongo.client.db(`source_audit_${crypto.randomUUID()}`);
        try {
            const scope = { ...auditScope };
            const store = new MongoSourceCommandAuditStore(db, scope);
            Object.assign(scope, { instanceId: "changed-after-construction" });
            await store.init();
            const event = auditEvent();
            const operations: string[] = [];
            const started = (value: CommandStartedEvent) => {
                if (value.command.$db === db.databaseName) {
                    operations.push(value.commandName);
                }
            };
            mongo.client.on("commandStarted", started);
            try {
                for (const patch of [
                    { instanceId: "foreign-cms" },
                    { siteId: "foreign-site" },
                    { status: 99 },
                    { token: "private-token" },
                ]) {
                    await expect(store.append({ ...event, ...patch })).rejects.toThrow();
                }
                expect(operations).toEqual([]);
                await store.append(event);
                expect(operations).toEqual(["insert"]);
            } finally {
                mongo.client.off("commandStarted", started);
            }
            const before = await db.collection("cms_source_command_audit").findOne({});
            await expect(
                new MongoSourceCommandAuditStore(db, auditScope).append({ ...event, stage: "completed" }),
            ).rejects.toThrow();
            expect(await db.collection("cms_source_command_audit").findOne({})).toEqual(before);
            await new MongoSourceCommandAuditStore(db, { ...auditScope, instanceId: "independent-cms" }).append({
                ...event,
                instanceId: "independent-cms",
            });
            expect(await db.collection("cms_source_command_audit").countDocuments()).toBe(2);
            expect(await db.listCollections({ name: "cms_gateway_command_audit" }).toArray()).toHaveLength(0);
        } finally {
            await db.dropDatabase();
        }
    });

    test("real audit write refusals block dispatch or retain the unknown outcome after a completed business effect", async () => {
        const db = mongo.client.db(`source_audit_${crypto.randomUUID()}`);
        const f = await nativeHttpJourney();
        try {
            const store = new MongoSourceCommandAuditStore(db, f.scope);
            await store.init();
            const gateway = new SourceCapabilityGateway({
                scope: f.scope,
                routes: f.resolver,
                transport: f.transport,
                authorize: async () => true,
                identities: { getOrCreate: async () => "opaque-authority-alias" },
                commandAudit: store,
            });
            const request = {
                ...f.scope,
                sourceId: f.pin.sourceId,
                capabilityId: "notes.write",
                actor: { kind: "administrator" as const, subjectId: "current-cms-administrator" },
                input: { text: "after" },
            };
            await db.command({ collMod: "cms_source_command_audit", validator: { "event.stage": { $ne: "started" } } });
            await expect(gateway.invoke(request)).rejects.toHaveProperty("code", "transport_failure");
            expect(f.state().writes).toBe(0);
            expect(await db.collection("cms_source_command_audit").countDocuments()).toBe(0);
            await db.command({
                collMod: "cms_source_command_audit",
                validator: { "event.stage": { $ne: "completed" } },
            });
            let requestId: string | undefined;
            try {
                await gateway.invoke(request);
            } catch (error) {
                expect(error).toHaveProperty("code", "outcome_unknown");
                requestId = (error as { requestId: string }).requestId;
            }
            expect(requestId).toBeString();
            expect(f.state().writes).toBe(1);
            const events = await db
                .collection("cms_source_command_audit")
                .find({ "event.requestId": requestId })
                .limit(10)
                .toArray();
            expect(events.map(({ event }) => event.stage).sort()).toEqual(["outcome-unknown", "started"]);
        } finally {
            await f.close();
            await db.dropDatabase();
        }
    });
});

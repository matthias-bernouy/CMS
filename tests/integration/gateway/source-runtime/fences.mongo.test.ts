import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import type { CommandStartedEvent } from "mongodb";
import { nativeRuntimeFixture } from "./fixture";
import { contentMongo } from "../../content/mongo";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native runtime final authority fences", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("warm native query records bounded store operations and foreign CMS input performs no IO", async () => {
        const f = await nativeRuntimeFixture(mongo.client.db(`source_fences_${crypto.randomUUID()}`));
        const counts = { reads: 0, writes: 0, sourceMetadata: 0 };
        const record = (event: CommandStartedEvent) => {
            if (event.databaseName !== f.db.databaseName) {
                return;
            }
            if (["find", "aggregate"].includes(event.commandName)) {
                counts.reads++;
            }
            if (["findAndModify", "insert", "update", "delete"].includes(event.commandName)) {
                counts.writes++;
            }
            if (["cms_source_heads", "cms_source_artifacts"].includes(event.command.find ?? event.command.aggregate)) {
                counts.sourceMetadata++;
            }
        };
        const query = {
            ...f.scope,
            sourceId: "example/notes",
            capabilityId: "notes.read",
            input: {},
            actor: { kind: "anonymous" as const },
        };
        try {
            expect((await f.gateway().invoker.invoke(query)).kind).toBe("success");
            mongo.client.on("commandStarted", record);
            expect((await f.gateway().invoker.invoke(query)).kind).toBe("success");
            // Independent SDK receiver grants add one fresh route (5 reads) and its final fence (2).
            expect(counts).toEqual({ reads: 54, writes: 0, sourceMetadata: 0 });
            const snapshot = { ...counts };
            await expect(f.gateway().invoker.invoke({ ...query, instanceId: "foreign:cms" })).rejects.toThrow();
            expect(counts).toEqual(snapshot);
        } finally {
            mongo.client.off("commandStarted", record);
            await f.close();
        }
    });

    test("a revoked forward key during DNS prevents SDK execution and quota writes", async () => {
        const f = await nativeRuntimeFixture(mongo.client.db(`source_fences_${crypto.randomUUID()}`));
        try {
            const notes = f.keys.get("example/notes")!;
            const identity = { ...notes.reference, direction: "forward" as const, credentialRef: notes.credentialRef };
            const key = (await f.credentials.state(identity))!;
            f.state.afterDns = async () => {
                f.state.afterDns = undefined;
                await f.credentials.revoke(identity, key.revision);
            };
            await expect(
                f.gateway().invoker.invoke({
                    ...f.scope,
                    sourceId: "example/notes",
                    capabilityId: "notes.read",
                    input: {},
                    actor: { kind: "anonymous" },
                }),
            ).rejects.toMatchObject({ code: "not_authorized" });
            expect(f.state.probes).toBe(1);
            expect(f.state.writes).toBe(0);
            expect(await f.db.collection("cms_source_capability_usage").countDocuments()).toBe(0);
            expect(await f.db.collection("cms_source_command_audit").countDocuments()).toBe(0);
        } finally {
            await f.close();
        }
    });
});

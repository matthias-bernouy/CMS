import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import type { CommandStartedEvent } from "mongodb";
import { nativeRuntimeFixture } from "./fixture";
import { contentMongo } from "../../content/mongo";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Source authority consistency", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("authority reads and journaled mutations override weaker parent database options", async () => {
        const db = mongo.client.db(`source_consistency_${crypto.randomUUID()}`, {
            readPreference: "secondaryPreferred",
            readConcern: { level: "local" },
            writeConcern: { w: 1, j: false },
        });
        const reads: CommandStartedEvent[] = [],
            writes: CommandStartedEvent[] = [];
        const record = (event: CommandStartedEvent) => {
            if (event.databaseName !== db.databaseName) {
                return;
            }
            const collection =
                event.command.find ?? event.command.aggregate ?? event.command.insert ?? event.command.update;
            if (!["cms_source_installations", "cms_source_selections"].includes(collection)) {
                return;
            }
            if (["find", "aggregate"].includes(event.commandName)) {
                reads.push(event);
            }
            if (["insert", "update"].includes(event.commandName)) {
                writes.push(event);
            }
        };
        mongo.client.on("commandStarted", record);
        let fixture: Awaited<ReturnType<typeof nativeRuntimeFixture>> | undefined;
        try {
            fixture = await nativeRuntimeFixture(db);
            const notes = fixture.keys.get("example/notes")!;
            const current = (await fixture.gateway().installations.get(notes.reference))!;
            await fixture.gateway().installations.setStatus(notes.reference, current.revision, "disabled");
            await fixture.reopen();
            expect((await fixture.gateway().installations.get(notes.reference))!.installation.status).toBe("disabled");
            expect(reads.length).toBeGreaterThan(0);
            expect(writes.length).toBeGreaterThan(0);
            for (const event of reads) {
                expect(event.command.readConcern).toEqual({ level: "majority" });
                expect(event.command.$readPreference?.mode ?? "primary").toBe("primary");
            }
            for (const event of writes) {
                expect(event.command.writeConcern).toEqual({ w: "majority", j: true });
            }
        } finally {
            mongo.client.off("commandStarted", record);
            await fixture?.close();
        }
    });
});

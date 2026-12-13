import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { MongoSourceInstallationMigration } from "@bernouy/repository/sources/runtime/migration/mongo";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import { nativeRuntimeFixture } from "./fixture";
import { runtimeClock } from "./definitions";
import { contentMongo } from "../../content/mongo";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("staged native Source activation", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("adopted authority is non-routable until actual authenticated SDK-host reports arrive; activation survives reopening", async () => {
        const f = await nativeRuntimeFixture(mongo.client.db(`source_adoption_${crypto.randomUUID()}`), true);
        try {
            const before = (await f.gateway().installations.page({ limit: 100 })).items;
            expect(before).toHaveLength(3);
            expect(before.every((row) => row.revision === 1 && row.observation === undefined)).toBe(true);
            await f.reopen();
            const write = () =>
                f.gateway().invoker.invoke({
                    ...f.scope,
                    sourceId: "example/notes",
                    capabilityId: "notes.write",
                    input: { text: "activated" },
                    actor: { kind: "administrator", subjectId: "cms-user", authorizationRevision: 1 },
                });
            await expect(write()).rejects.toMatchObject({ code: "not_ready" });
            expect(f.state.writes).toBe(0);
            expect(f.state.probes).toBe(0);
            expect(await f.db.collection("cms_source_command_audit").countDocuments()).toBe(0);
            for (const key of f.keys.values()) {
                const response = await fetch(`${f.origin}${SOURCE_RUNTIME_REPORT_PATH}`, {
                    headers: { authorization: `Bearer ${key.forward}` },
                });
                expect(response.status).toBe(200);
                const report = await response.json();
                const installations = f.gateway().installations;
                const current = (await installations.get(key.reference))!;
                const observed = await installations.recordObservation(key.reference, current.revision, report);
                expect(observed.revision).toBe(2);
                expect(observed.authorityDigest).toBe(current.authorityDigest);
                expect(observed.observation?.report.source.sourceId).toBe(key.reference.sourceId);
            }
            await f.reopen();
            expect((await write()).kind).toBe("success");
            expect(f.state.writes).toBe(1);
            expect(f.state.text).toBe("activated");
            const notes = before.find(({ installation }) => installation.approval.source.sourceId === "example/notes")!;
            const gateway = f.gateway();
            const pin = notes.installation.approval.source;
            const source = (await gateway.sources.get(pin.sourceId, pin.version))!;
            const adoption = new MongoSourceInstallationMigration(f.db, f.scope, runtimeClock);
            const reference = f.keys.get("example/notes")!.reference;
            const snapshot = await gateway.installations.get(reference);
            await expect(adoption.adopt(notes.installation, source)).rejects.toThrow("MIGRATION_CONFLICT");
            expect(await gateway.installations.get(reference)).toEqual(snapshot);
            expect(f.state.writes).toBe(1);
        } finally {
            await f.close();
        }
    });
});

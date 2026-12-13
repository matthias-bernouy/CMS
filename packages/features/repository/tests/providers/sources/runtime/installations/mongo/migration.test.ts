import { describe, expect, test } from "bun:test";
import { MongoSourceInstallationMigration } from "@bernouy/repository/sources/runtime/migration/mongo";
import type { SourceInstallation } from "@bernouy/ulvia-sources/runtime";
import { nativeMongoFixture } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("explicit native installation adoption", () => {
    const fixture = nativeMongoFixture();
    test("exact concurrent retries adopt one unobserved record and never overwrite an activated or differing record", async () => {
        const f = await fixture();
        const migration = new MongoSourceInstallationMigration(f.db, f.scope, f.clock);
        await migration.init();
        const input = { ...f.installation, configuration: {} };
        const first = migration.adopt(input, f.source);
        input.endpoint = "https://changed.example.test";
        const [adopted, retried] = await Promise.all([first, migration.adopt(f.installation, f.source)]);
        expect(adopted).toEqual(retried);
        expect(adopted.revision).toBe(1);
        expect(adopted.observation).toBeUndefined();
        expect(adopted.installation.endpoint).toBe(f.installation.endpoint);
        expect(await f.db.collection("cms_source_installations").countDocuments()).toBe(1);
        const reopened = new MongoSourceInstallationMigration(f.db, f.scope, f.clock);
        expect(await reopened.adopt(f.installation, f.source)).toEqual(adopted);
        await expect(reopened.adopt({ ...f.installation, status: "disabled" }, f.source)).rejects.toThrow(
            "MIGRATION_CONFLICT",
        );
        expect(await f.store.get(f.reference)).toEqual(adopted);
        await f.store.recordObservation(f.reference, 1, f.report);
        const active = await f.store.get(f.reference);
        await expect(reopened.adopt(f.installation, f.source)).rejects.toThrow("MIGRATION_CONFLICT");
        expect(await f.store.get(f.reference)).toEqual(active);
        await f.store.setStatus(f.reference, 2, "revoked");
        const revoked = await f.store.get(f.reference);
        await expect(reopened.adopt(f.installation, f.source)).rejects.toThrow("MIGRATION_CONFLICT");
        expect(await f.store.get(f.reference)).toEqual(revoked);
    });

    test("foreign, malformed, predecessor and future inputs refuse before any database operation", async () => {
        const f = await fixture();
        const migration = new MongoSourceInstallationMigration(f.db, f.scope, f.clock);
        let operations = 0;
        const record = () => {
            operations++;
        };
        f.client.on("commandStarted", record);
        try {
            const { format: _format, ...missing } = f.installation;
            const invalid = [
                { ...f.installation, instanceId: "foreign-instance" },
                { ...f.installation, siteId: "foreign-site" },
                { ...f.installation, endpoint: "https://unapproved.example.test" },
                { ...f.installation, providerId: "example/old-provider" },
                missing,
                { siteId: "default", providerId: "example/provider", approval: { manifestDigest: "legacy" } },
                { ...f.installation, updatedAt: "2099-01-01T00:00:00Z" },
                {
                    ...f.installation,
                    createdAt: "2000-01-01T00:00:00Z",
                    approval: { ...f.installation.approval, approvedAt: "2000-01-01T00:00:00Z" },
                },
                { ...f.installation, observation: { report: f.report, observedAt: f.clock() } },
            ];
            for (const value of invalid) {
                await expect(migration.adopt(value as SourceInstallation, f.source)).rejects.toThrow();
                expect(operations).toBe(0);
            }
        } finally {
            f.client.off("commandStarted", record);
        }
        expect(await f.db.collection("cms_source_installations").countDocuments()).toBe(0);
    });
});

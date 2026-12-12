import { describe, expect, test } from "bun:test";
import { MongoSourceInstallationStore } from "@bernouy/repository/sources/runtime/mongo";
import { nativeMongoFixture } from "./fixture";
import { installationLifecycle } from "../lifecycle";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Source Mongo installations", () => {
    const fixture = nativeMongoFixture();

    test("actual persisted approval, status, observation, terminal revocation and restart", async () => {
        const f = await fixture();
        try {
            await installationLifecycle(f.store, f);
            const restarted = new MongoSourceInstallationStore(f.db, f.scope, f.catalogue, f.clock);
            expect(await restarted.get(f.reference)).toEqual(await f.store.get(f.reference));
            const foreign = { ...f.reference, instanceId: "foreign-instance" };
            expect(() => restarted.get(foreign)).toThrow("another instance or site");
        } finally {
            await f.db.dropDatabase();
        }
    });

    test("database revision CAS and unique composite keys admit one concurrent winner", async () => {
        const f = await fixture();
        try {
            const competing = new MongoSourceInstallationStore(f.db, f.scope, f.catalogue, f.clock);
            const approval = await Promise.allSettled([f.store.approve(f.command), competing.approve(f.command)]);
            expect(approval.filter((result) => result.status === "fulfilled")).toHaveLength(1);
            const mutations = await Promise.allSettled([
                f.store.setStatus(f.reference, 1, "disabled"),
                competing.setStatus(f.reference, 1, "revoked"),
            ]);
            expect(mutations.filter((result) => result.status === "fulfilled")).toHaveLength(1);
            expect((await f.store.get(f.reference))?.revision).toBe(2);
            expect(await f.db.collection("cms_source_installations").countDocuments()).toBe(1);
            const foreign = new MongoSourceInstallationStore(
                f.db,
                { ...f.scope, instanceId: "foreign-instance" },
                f.catalogue,
                f.clock,
            );
            await foreign.approve({
                ...f.command,
                candidate: { ...f.command.candidate, instanceId: "foreign-instance" },
            });
            expect((await f.store.page({ limit: 100 })).items).toHaveLength(1);
            expect((await foreign.page({ limit: 100 })).items).toHaveLength(1);
        } finally {
            await f.db.dropDatabase();
        }
    });
});

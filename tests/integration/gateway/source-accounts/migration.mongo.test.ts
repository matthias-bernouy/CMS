import { expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { accountSourceFixture } from "./fixture";
import {
    applyAccountSourceTransition,
    prepareAccountSourceTransition,
} from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/accounts";
import { AccountSourceJournal } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/accounts/journal";
import {
    planAccountSource,
    parseAccountSourcePlan,
} from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/accounts/plan";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "account Source association preflight is read-only, resumes a lost completion and preserves later user changes",
    async () => {
        const mongo = await contentMongo();
        try {
            const db = mongo.client.db();
            const f = await accountSourceFixture(db);
            const prepared = await f.prepare();
            expect(await db.collection("cms_source_account_transitions").countDocuments()).toBe(0);
            expect(await f.records.read()).toEqual(f.before);
            f.setStopped(false);
            await expect(applyAccountSourceTransition(prepared)).rejects.toThrow("WRITERS_ACTIVE");
            expect(await f.records.read()).toEqual(f.before);
            f.setStopped(true);
            await expect(
                applyAccountSourceTransition(prepared, async () => {
                    throw new Error("CRASH_AFTER_BINDINGS");
                }),
            ).rejects.toThrow("CRASH_AFTER_BINDINGS");
            expect(await f.records.read()).toEqual(prepared.plan.after);
            expect((await prepared.journal.read())?.completed).toBe(false);
            await applyAccountSourceTransition(await f.prepare());
            expect((await prepared.journal.read())?.completed).toBe(true);
            expect(await f.records.read()).toEqual(prepared.plan.after);
            const after = prepared.plan.after!;
            expect(after.emailVerification).toEqual({
                ...f.before.emailVerification,
                source: prepared.plan.nextIdentity,
            });
            expect(after.passwordReset).toEqual({ ...f.before.passwordReset, source: prepared.plan.nextIdentity });
            const later = {
                ...after,
                revision: after.revision + 1,
                passwordReset: { ...after.passwordReset, version: 9 },
            };
            expect(await f.records.replace(later, after.revision)).toBe(true);
            await applyAccountSourceTransition(await f.prepare());
            expect(await f.records.read()).toEqual(later);
            expect(() => parseAccountSourcePlan({ ...f.scope, instanceId: "foreign" }, prepared.plan)).toThrow();
            const foreign = { ...f.proposal, instanceId: "foreign" };
            await expect(prepareAccountSourceTransition(db, foreign, f.gate)).rejects.toThrow();
            expect(await f.records.read()).toEqual(later);
        } finally {
            await mongo.close();
        }
    },
    60_000,
);

integration(
    "unreviewed or changed account associations refuse without business writes or implicit reassociation",
    async () => {
        const mongo = await contentMongo();
        try {
            const db = mongo.client.db();
            const f = await accountSourceFixture(db);
            expect(() =>
                planAccountSource(f.proposal, {
                    ...f.before,
                    emailVerification: { ...f.before.emailVerification, source: "unreviewed-service" },
                }),
            ).toThrow();
            const prepared = await f.prepare();
            const changed = {
                ...f.before,
                revision: f.before.revision + 1,
                passwordReset: { ...f.before.passwordReset, version: 8 },
            };
            await f.records.replace(changed, f.before.revision);
            await expect(applyAccountSourceTransition(prepared)).rejects.toThrow("STATE_CHANGED");
            expect(await f.records.read()).toEqual(changed);
            await expect(f.prepare()).rejects.toThrow("STATE_CHANGED");
            expect((await new AccountSourceJournal(db, f.scope).read())?.completed).toBe(false);
            await db
                .collection("account_email_configuration_v1")
                .updateOne({ _id: "configuration" } as never, { $set: { unrelated: "x".repeat(32 * 1024) } });
            await expect(f.prepare()).rejects.toThrow("RECORD_CORRUPT");
            expect(await db.collection("account_email_configuration_v1").countDocuments()).toBe(1);
        } finally {
            await mongo.close();
        }
    },
    60_000,
);

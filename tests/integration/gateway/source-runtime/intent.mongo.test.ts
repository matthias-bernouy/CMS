import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { MongoOfficialSourceStateJournal } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/journal";
import type { OfficialSourceStateProposal } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/interfaces";
import { contentMongo } from "../../content/mongo";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { sourceStateIntentDigest } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/intent";

const scope = { instanceId: "instance:intent", siteId: "default" };
/** Journal framing fixture only; real official proposals are independently exercised on five migrated sites. */
const proposal: OfficialSourceStateProposal = {
    format: "ulvia-official-source-state-proposal/v1",
    ...scope,
    expectedSnapshotDigest: `sha256:${"a".repeat(64)}`,
    installations: [],
    selections: [],
    grants: { default: "allow-selected", denied: [] },
    authority: { sources: [], capabilities: [], machine: [], delegated: [] },
    retired: [],
    runtimeReadiness: "not-evaluated",
};
describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native migration intent journal", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("concurrent/reopened retries retain one approval timestamp; completion is monotonic and scopes cannot collide", async () => {
        const db = mongo.client.db(`source_intent_${crypto.randomUUID()}`);
        const first = new MongoOfficialSourceStateJournal(db, scope, () => "2026-12-13T10:00:00Z");
        const second = new MongoOfficialSourceStateJournal(db, scope, () => "2026-12-13T10:01:00Z");
        const results = await Promise.all([first.prepare(proposal), second.prepare(proposal)]);
        expect(results[0]).toEqual(results[1]);
        expect(results[0]!.completed).toBe(false);
        expect(await second.prepare(proposal)).toEqual(results[0]);
        expect(await db.collection("cms_source_state_transitions").countDocuments()).toBe(1);
        await Promise.all([first.complete(results[0]!.digest), second.complete(results[1]!.digest)]);
        expect((await first.read())?.completed).toBe(true);
        expect((await second.prepare(proposal)).intent.approvedAt).toBe(results[0]!.intent.approvedAt);
        const before = await first.read();
        await expect(
            second.prepare({ ...proposal, expectedSnapshotDigest: `sha256:${"b".repeat(64)}` }),
        ).rejects.toThrow("INTENT_CONFLICT");
        await expect(second.complete(`sha256:${"b".repeat(64)}`)).rejects.toThrow("INTENT_CHANGED");
        expect(await first.read()).toEqual(before);
        const foreignScope = { ...scope, instanceId: "instance:other" };
        const isolated = new MongoOfficialSourceStateJournal(db, foreignScope, () => "2026-12-13T10:02:00Z");
        expect(await isolated.read()).toBeNull();
        await isolated.prepare({ ...proposal, ...foreignScope });
        expect(await db.collection("cms_source_state_transitions").countDocuments()).toBe(2);
        expect(await first.read()).toEqual(before);
        await expect(first.prepare({ ...proposal, ...foreignScope })).rejects.toThrow();
        expect(await first.read()).toEqual(before);
    });

    test("malformed headers, unknown formats and body corruption refuse without repair or accidental completion", async () => {
        const db = mongo.client.db(`source_intent_${crypto.randomUUID()}`);
        const store = new MongoOfficialSourceStateJournal(db, scope, () => "2026-12-13T10:00:00Z");
        const original = await store.prepare(proposal);
        const rows = db.collection("cms_source_state_transitions");
        const baseline = (await rows.findOne({}))!;
        for (const change of [
            { completed: [false] },
            { completed: "false" },
            { bytes: [baseline.bytes] },
            { digest: [baseline.digest] },
            { format: "unknown" },
            { canonicalJson: baseline.canonicalJson.replace("not-evaluated", "not-validated") },
        ]) {
            await rows.replaceOne({ _id: baseline._id }, { ...baseline, ...change });
            const before = await rows.findOne({});
            await expect(store.read()).rejects.toThrow();
            await expect(store.prepare(proposal)).rejects.toThrow();
            await expect(store.complete(original.digest)).rejects.toThrow();
            expect(await rows.findOne({})).toEqual(before);
        }
        const malformed = JSON.parse(baseline.canonicalJson);
        delete malformed.proposal.authority;
        const canonicalJson = canonicalizeIJson(malformed);
        await rows.replaceOne(
            { _id: baseline._id },
            {
                ...baseline,
                canonicalJson,
                bytes: Buffer.byteLength(canonicalJson),
                digest: sourceStateIntentDigest(canonicalJson),
            },
        );
        const before = await rows.findOne({});
        await expect(store.read()).rejects.toThrow();
        await expect(store.prepare(proposal)).rejects.toThrow();
        await expect(store.complete(sourceStateIntentDigest(canonicalJson))).rejects.toThrow();
        expect(await rows.findOne({})).toEqual(before);
    });

    test("missing required proposal fields and unknown nested data refuse before storage", async () => {
        const db = mongo.client.db(`source_intent_${crypto.randomUUID()}`);
        const store = new MongoOfficialSourceStateJournal(db, scope, () => "2026-12-13T10:00:00Z");
        const { authority: _authority, ...missing } = proposal;
        let operations = 0;
        const record = () => {
            operations++;
        };
        mongo.client.on("commandStarted", record);
        try {
            for (const invalid of [
                missing,
                { ...proposal, token: "never-persist-this-test-value" },
                { ...proposal, authority: { ...proposal.authority, token: "never-persist-this-test-value" } },
                { ...proposal, authority: { ...proposal.authority, machine: [{ source: 0, target: 0 }] } },
            ]) {
                await expect(store.prepare(invalid as OfficialSourceStateProposal)).rejects.toThrow();
                expect(operations).toBe(0);
            }
        } finally {
            mongo.client.off("commandStarted", record);
        }
        expect(await db.collection("cms_source_state_transitions").countDocuments()).toBe(0);
    });
});

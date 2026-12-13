import { beforeAll, afterAll, describe, test, expect } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { nativeMigrationFixtures } from "./fixture";
import { applyOfficialSourceState } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/application";
import { MongoOfficialSourceStateJournal } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/journal";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { MongoSourceInstallationStore, MongoSourceSelectionStore } from "@bernouy/repository/sources/runtime/mongo";
import { CatalogueSourceSelectionDependencies } from "@bernouy/repository/sources/runtime";
import { assertMigrationRefusals } from "./refusals";
import { observeBetweenAttempts } from "./observation";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "offline native Source state application",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        let setup: Awaited<ReturnType<typeof nativeMigrationFixtures>>;
        beforeAll(async () => {
            mongo = await contentMongo();
            setup = await nativeMigrationFixtures(mongo.client);
        }, 240_000);
        afterAll(async () => {
            try {
                await setup?.close();
            } finally {
                await mongo?.close();
            }
        }, 30_000);

        test("five sites resume partial keys, installations and selection commits; completed replay preserves successor state", async () => {
            for (const [index, fixture] of setup.fixtures.entries()) {
                const { site, proposal, readSnapshot, clock, assertMaintenance } = fixture;
                const scope = { instanceId: proposal.instanceId, siteId: proposal.siteId };
                const credentials = await fixture.credentials();
                const options = {
                    db: site.db,
                    artifacts: site.artifacts,
                    endpoint: site.endpoint,
                    proposal,
                    readSnapshot,
                    clock,
                    assertMaintenance,
                    credentials,
                };
                const legacyBefore = await readSnapshot();
                fixture.setStopped(false);
                await expect(applyOfficialSourceState(options)).rejects.toThrow("WRITERS_ACTIVE");
                fixture.setStopped(true);
                await expect(
                    applyOfficialSourceState({
                        ...options,
                        proposal: { ...proposal, expectedSnapshotDigest: `sha256:${"0".repeat(64)}` },
                    }),
                ).rejects.toThrow("PROPOSAL_CHANGED");
                await expect(
                    applyOfficialSourceState({
                        ...options,
                        readSnapshot: setup.fixtures[(index + 1) % 5]!.readSnapshot,
                    }),
                ).rejects.toThrow("PROPOSAL_CHANGED");
                expect(await site.db.collection("cms_source_state_transitions").countDocuments()).toBe(0);
                expect(await site.db.collection("cms_source_credentials").countDocuments()).toBe(0);
                expect(await site.db.collection("cms_source_installations").countDocuments()).toBe(0);
                let installations = 0;
                let created = 0;
                const original = credentials.create.bind(credentials);
                if (index === 3) {
                    credentials.create = async (value) => {
                        const state = await original(value);
                        if (++created === 1) {
                            throw new Error("TEST_CRASH_AFTER_FIRST_KEY");
                        }
                        return state;
                    };
                }
                const crashing = applyOfficialSourceState({
                    ...options,
                    progress: async (step) => {
                        if (index === 0 && step === "credentials") {
                            throw new Error("TEST_CRASH_AFTER_KEYS");
                        }
                        if (
                            index === 1 &&
                            step === "installation" &&
                            ++installations === Math.floor(proposal.installations.length / 2)
                        ) {
                            throw new Error("TEST_CRASH_AFTER_HALF_INSTALLATIONS");
                        }
                        if (index === 2 && step === "selections") {
                            throw new Error("TEST_CRASH_AFTER_SELECTIONS");
                        }
                    },
                });
                if (index < 4) {
                    await expect(crashing).rejects.toThrow("TEST_CRASH");
                } else {
                    expect((await crashing).completed).toBe(true);
                }
                const journal = new MongoOfficialSourceStateJournal(site.db, scope, clock);
                const prepared = (await journal.read())!;
                const keysBefore = await site.db.collection("cms_source_credentials").find({}).toArray();
                fixture.later();
                const observed = index === 2 ? await observeBetweenAttempts(fixture) : null;
                const reopenedCredentials = await fixture.credentials();
                const result = await applyOfficialSourceState({ ...options, credentials: reopenedCredentials });
                expect(result.completed).toBe(true);
                expect(result.intent.approvedAt).toBe(prepared.intent.approvedAt);
                for (const key of keysBefore) {
                    expect(await site.db.collection("cms_source_credentials").findOne({ _id: key._id })).toEqual(key);
                }
                const rows = await site.db.collection("cms_source_installations").find({}).toArray();
                expect(rows).toHaveLength(proposal.installations.length);
                const records = rows.map((row) => JSON.parse(row.canonicalJson));
                expect(records.filter((row) => row.observation)).toEqual(
                    observed ? [{ format: "ulvia-source-installation-record/v1", ...observed }] : [],
                );
                expect(records.filter((row) => !row.observation).every((row) => row.revision === 1)).toBe(true);
                expect(await site.db.collection("cms_source_credentials").countDocuments()).toBe(
                    proposal.installations.length * 2,
                );
                const fingerprints = await site.db.collection("cms_source_credentials").distinct("fingerprint");
                expect(fingerprints).toHaveLength(proposal.installations.length * 2);
                expect(await readSnapshot()).toEqual(legacyBefore);
                const sources = new MongoSourceCatalogue(site.db);
                const catalogue = { get: sources.get.bind(sources), isSelectable: async () => true };
                const native = new MongoSourceInstallationStore(site.db, scope, catalogue, clock);
                const selected = new MongoSourceSelectionStore(
                    site.db,
                    scope,
                    new CatalogueSourceSelectionDependencies(catalogue, native),
                    clock,
                );
                await selected.replace(scope, proposal.selections, 1, {
                    ...proposal.grants,
                    denied: [
                        ...proposal.grants.denied,
                        { sourceId: "ulvia/cms.access", capabilityId: "future-capability" },
                    ],
                });
                const target = proposal.installations[0]!.candidate;
                const reference = { ...scope, sourceId: target.source.sourceId, installationId: target.id };
                await native.setStatus(reference, observed?.revision ?? 1, "disabled");
                const successor = await selected.get(scope);
                const disabled = await native.get(reference);
                fixture.later();
                let writes = 0;
                const record = (event: { commandName: string }) => {
                    if (["insert", "update", "delete", "findAndModify"].includes(event.commandName)) {
                        writes++;
                    }
                };
                mongo.client.on("commandStarted", record);
                try {
                    expect(
                        (await applyOfficialSourceState({ ...options, credentials: await fixture.credentials() }))
                            .completed,
                    ).toBe(true);
                } finally {
                    mongo.client.off("commandStarted", record);
                }
                expect(writes).toBe(0);
                expect(await selected.get(scope)).toEqual(successor);
                expect(await native.get(reference)).toEqual(disabled);
                expect(await readSnapshot()).toEqual(legacyBefore);
            }
        }, 240_000);
        test("occupied state, key revocation and loss of the offline maintenance lease refuse without repair", async () => {
            await assertMigrationRefusals(mongo.client, setup.fixtures[0]!);
        }, 120_000);
    },
);

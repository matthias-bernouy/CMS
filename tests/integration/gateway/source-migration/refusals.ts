import { expect } from "bun:test";
import type { MongoClient } from "mongodb";
import type { nativeMigrationFixtures } from "./fixture";
import { applyOfficialSourceState } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/application";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { credentialCrypto } from "../source-http/credentials/fixture";
import { MongoOfficialSourceStateJournal } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/journal";

export async function assertMigrationRefusals(
    client: MongoClient,
    fixture: Awaited<ReturnType<typeof nativeMigrationFixtures>>["fixtures"][number],
) {
    for (const failure of ["occupied-installation", "occupied-key", "revocation", "maintenance-lost"] as const) {
        const db = client.db(`source_refuse_${crypto.randomUUID()}`);
        try {
            // Independent offline metadata checkpoint. No native keys, selections or journal are copied.
            for (const collection of ["cms_source_heads", "cms_source_artifacts"]) {
                const rows = await fixture.site.db.collection(collection).find({}).toArray();
                if (rows.length) {
                    await db.collection(collection).insertMany(rows);
                }
            }
            const credentials = new MongoSourceCredentialStore(db, credentialCrypto(db), fixture.clock);
            await credentials.init();
            const { proposal, readSnapshot, clock } = fixture;
            const scope = { instanceId: proposal.instanceId, siteId: proposal.siteId };
            const candidate = proposal.installations[0]!.candidate;
            const identity = {
                ...scope,
                sourceId: candidate.source.sourceId,
                installationId: candidate.id,
                direction: "forward" as const,
                credentialRef: candidate.credentialRef,
            };
            let stopped = true;
            const options = {
                db,
                credentials,
                proposal,
                readSnapshot,
                clock,
                artifacts: fixture.site.artifacts,
                endpoint: fixture.site.endpoint,
                assertMaintenance: async () => {
                    if (!stopped) {
                        throw new Error("TEST_MAINTENANCE_LOST");
                    }
                },
            };
            const journal = new MongoOfficialSourceStateJournal(db, scope, clock);
            if (failure === "occupied-installation") {
                const row = (await fixture.site.db.collection("cms_source_installations").findOne({}))!;
                await db.collection("cms_source_installations").insertOne(row);
                await expect(applyOfficialSourceState(options)).rejects.toThrow("INSTALLATION_CONFLICT");
                expect(await db.collection("cms_source_installations").findOne({})).toEqual(row);
                expect(await journal.read()).toBeNull();
                continue;
            }
            if (failure === "occupied-key") {
                const before = await credentials.create({
                    identity,
                    secret: "occupied-reference-test-secret-minimum32",
                });
                await expect(applyOfficialSourceState(options)).rejects.toThrow("CREDENTIAL_CONFLICT");
                expect(await credentials.state(identity)).toEqual(before);
                expect(await journal.read()).toBeNull();
                expect(await db.collection("cms_source_installations").countDocuments()).toBe(0);
                continue;
            }
            if (failure === "revocation") {
                await expect(
                    applyOfficialSourceState({
                        ...options,
                        progress: async (step) => {
                            if (step === "selections") {
                                await credentials.revoke(identity, 1);
                            }
                        },
                    }),
                ).rejects.toThrow("CREDENTIAL_CONFLICT");
                expect((await journal.read())!.completed).toBe(false);
                const before = await credentials.state(identity);
                const selected = await db.collection("cms_source_selections").findOne({});
                await expect(applyOfficialSourceState(options)).rejects.toThrow("CREDENTIAL_CONFLICT");
                expect(await credentials.state(identity)).toEqual(before);
                expect(await db.collection("cms_source_selections").findOne({})).toEqual(selected);
                continue;
            }
            const create = credentials.create.bind(credentials);
            credentials.create = async (value) => {
                const state = await create(value);
                stopped = false;
                return state;
            };
            await expect(applyOfficialSourceState(options)).rejects.toThrow("MAINTENANCE_LOST");
            expect((await journal.read())!.completed).toBe(false);
            expect(await db.collection("cms_source_installations").countDocuments()).toBe(0);
            expect(await db.collection("cms_source_credentials").countDocuments()).toBe(1);
            const before = await credentials.state(identity);
            stopped = true;
            const reopened = new MongoSourceCredentialStore(db, credentialCrypto(db), fixture.clock);
            await reopened.init();
            expect((await applyOfficialSourceState({ ...options, credentials: reopened })).completed).toBe(true);
            expect(await reopened.state(identity)).toEqual(before);
        } finally {
            await db.dropDatabase();
        }
    }
}

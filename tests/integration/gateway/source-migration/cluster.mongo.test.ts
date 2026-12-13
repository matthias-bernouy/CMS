import { beforeAll, afterAll, describe, test, expect } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { nativeMigrationFixtures } from "./fixture";
import { officialSourceClusterPlan } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/cluster/plan";
import { applyOfficialSourceCluster } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/cluster/apply";
import { MongoOfficialSourceStateJournal } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/journal";
import { assertClusterBoundaries } from "./cluster.bounds";
import { nativeOperatorFixture } from "./operator";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "reviewed offline native cluster transition",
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

        test("all five sites preflight without writes; a shared scoped key registry and interrupted coordinator resume one reviewed plan", async () => {
            let timestamp = Date.now();
            const clock = () => new Date(timestamp).toISOString();
            const first = setup.fixtures[0]!;
            const operator = await nativeOperatorFixture(
                mongo.client,
                first.site.artifacts,
                first.site.endpoint,
                clock,
            );
            const credentials = operator.credentials;
            try {
                const options = {
                    mongo: mongo.client,
                    artifacts: first.site.artifacts,
                    endpoint: first.site.endpoint,
                    credentials,
                    clock,
                    assertMaintenance: first.assertMaintenance,
                };
                await assertClusterBoundaries(options, first.site.instance.id);
                let writes = 0;
                const record = (event: { commandName: string }) => {
                    if (["insert", "update", "delete", "findAndModify"].includes(event.commandName)) {
                        writes++;
                    }
                };
                mongo.client.on("commandStarted", record);
                let plan: Awaited<ReturnType<typeof officialSourceClusterPlan>>;
                try {
                    plan = await officialSourceClusterPlan(options);
                    expect(writes).toBe(0);
                } finally {
                    mongo.client.off("commandStarted", record);
                }
                expect(plan.instances).toBe(5);
                timestamp -= 60_000;
                await expect(operator.plan()).rejects.toThrow("CLOCK_PREDATES_CHECKPOINT");
                timestamp += 60_000;
                const operatorPlan = await operator.plan();
                expect(operatorPlan.cluster).toEqual(plan);
                await expect(operator.apply(`sha256:${"0".repeat(64)}`)).rejects.toThrow("CHECKPOINT_PLAN_CHANGED");
                expect(plan.installations).toBe(
                    setup.fixtures.reduce((total, fixture) => total + fixture.proposal.installations.length, 0),
                );
                timestamp += 60_000;
                expect(await officialSourceClusterPlan(options)).toEqual(plan);
                await expect(applyOfficialSourceCluster(options, `sha256:${"0".repeat(64)}`)).rejects.toThrow(
                    "CLUSTER_PLAN_CHANGED",
                );
                expect(await mongo.client.db().collection("cms_source_credentials").countDocuments()).toBe(0);
                const snapshots = await Promise.all(setup.fixtures.map((fixture) => fixture.readSnapshot()));
                await expect(
                    applyOfficialSourceCluster(
                        {
                            ...options,
                            completedInstance: async () => {
                                throw new Error("TEST_COORDINATOR_CRASH");
                            },
                        },
                        plan.digest,
                    ),
                ).rejects.toThrow("COORDINATOR_CRASH");
                const completed = [];
                for (const fixture of setup.fixtures) {
                    const scope = { instanceId: fixture.proposal.instanceId, siteId: fixture.proposal.siteId };
                    const state = await new MongoOfficialSourceStateJournal(fixture.site.db, scope, clock).read();
                    if (state?.completed) {
                        completed.push(fixture);
                    }
                }
                expect(completed).toHaveLength(1);
                const before = await mongo.client.db().collection("cms_source_credentials").find({}).toArray();
                timestamp += 60_000;
                expect(await operator.apply(operatorPlan.digest)).toEqual(operatorPlan);
                expect(await operator.apply(operatorPlan.digest)).toEqual(operatorPlan);
                for (const key of before) {
                    expect(
                        await mongo.client.db().collection("cms_source_credentials").findOne({ _id: key._id }),
                    ).toEqual(key);
                }
                expect(await mongo.client.db().collection("cms_source_credentials").countDocuments()).toBe(
                    plan.installations * 2,
                );
                for (const [index, fixture] of setup.fixtures.entries()) {
                    const scope = { instanceId: fixture.proposal.instanceId, siteId: fixture.proposal.siteId };
                    const state = await new MongoOfficialSourceStateJournal(fixture.site.db, scope, clock).read();
                    expect(state?.completed).toBe(true);
                    expect(await fixture.readSnapshot()).toEqual(snapshots[index]);
                    expect(await fixture.site.db.collection("cms_source_credentials").countDocuments()).toBe(0);
                    expect(await fixture.site.db.collection("cms_source_installations").countDocuments()).toBe(
                        fixture.proposal.installations.length,
                    );
                }
                expect((await first.site.registry.get(setup.fixtures[4]!.site.instance.id))?.status).toBe("disabled");
            } finally {
                await operator.close();
            }
        }, 240_000);
    },
);

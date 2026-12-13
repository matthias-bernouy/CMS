import { expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { nativeEventMachine } from "../source-events/fixture";
import { legacyEventState } from "./fixture";
import {
    prepareEventSourceTransition,
    applyEventSourceTransition,
} from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/events";
import { EventSourceJournal } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/events/journal";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary offline cutover resumes migrated subscriptions, unfinished membership and frozen handoff without changing receipt or recipient identities",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            let seeded: Awaited<ReturnType<typeof legacyEventState>> | undefined;
            let prepared: Awaited<ReturnType<typeof prepareEventSourceTransition>> | undefined;
            const f = await ordinarySourceHostFixture(mongo.url, async (context) => {
                seeded = await legacyEventState(context);
                prepared = await prepareEventSourceTransition(
                    context.db,
                    context.proposal,
                    context.snapshot,
                    async () => {},
                    () => new Date().toISOString(),
                );
                expect(prepared.plan.locations.map(({ table }) => table).sort()).toEqual([
                    "domain_event_outbox",
                    "event_membership_heads",
                    "event_publications",
                    "event_subscription_history",
                    "event_subscriptions",
                ]);
                expect(await context.db.collection("cms_source_event_transitions").countDocuments()).toBe(0);
                let writes = 0;
                await expect(
                    applyEventSourceTransition(prepared, async () => {
                        if (++writes === 2) {
                            throw new Error("TEST_EVENT_SOURCE_CRASH_AFTER_SECOND_CAS");
                        }
                    }),
                ).rejects.toThrow("TEST_EVENT_SOURCE_CRASH_AFTER_SECOND_CAS");
                const retry = await prepareEventSourceTransition(
                    context.db,
                    context.proposal,
                    context.snapshot,
                    async () => {},
                    () => new Date().toISOString(),
                );
                expect(retry.digest).toBe(prepared.digest);
                expect(retry.previous?.completed).toBe(false);
                // The ordinary whole-cluster application below resumes this retained business intent.
            });
            closeFixture = f.close;
            if (!seeded || !prepared) {
                throw new Error("Event migration fixture did not capture its stopped predecessor");
            }
            const seed = seeded;
            const original = seed.publication.fanout.batch.record;
            const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
            const lease = await f.nativeHost().sourceGateway(f.instance);
            try {
                expect((await new EventSourceJournal(db, seed.proposal).read())?.completed).toBe(true);
                const head = await db.collection<{ _id: string }>("event_membership_heads").findOne({ _id: "default" });
                expect(head).not.toHaveProperty("pending");
                const subscriptions = await db
                    .collection("event_subscriptions")
                    .find({}, { projection: { "record.id": 1, "record.target": 1 } })
                    .limit(10)
                    .toArray();
                expect(subscriptions).toHaveLength(2);
                expect(
                    subscriptions.every(
                        ({ record }) => JSON.stringify(record.target) === JSON.stringify(seed.mapping.next),
                    ),
                ).toBe(true);
                const deadline = Date.now() + 15000;
                let delivered = false;
                while (Date.now() < deadline) {
                    const row = await db.collection("domain_event_outbox").findOne({ "record.id": original.id });
                    if (row?.record.deliveries[0]?.state === "delivered") {
                        expect(row.record.deliveries).toHaveLength(1);
                        expect(row.record.deliveries[0].id).toBe(original.deliveries[0].id);
                        expect(row.record.fingerprint).toBe(original.fingerprint);
                        expect(row.record.event.causation).toEqual(["a".repeat(64)]);
                        expect(row.record.deliveries[0].subscription.target).toEqual(seed.mapping.next);
                        delivered = true;
                        break;
                    }
                    await Bun.sleep(50);
                }
                expect(delivered).toBe(true);
                const access = await nativeEventMachine(lease.resource, f.sourceCredentials, "ulvia/cms.access");
                expect(
                    await access.invoke("ulvia/cms.events", "events.publish", seed.input, { authority: "source" }),
                ).toMatchObject({
                    kind: "success",
                    output: { occurrenceId: seed.publication.occurrenceId, accepted: true },
                });
                const workflow = await nativeEventMachine(lease.resource, f.sourceCredentials, "ulvia/cms.workflows");
                expect(
                    await workflow.invoke(
                        "ulvia/cms.events",
                        "subscriptions.update",
                        {
                            consumerContractId: "ulvia/cms.workflows",
                            subscriptionId: "retained-native-event",
                            expectedRevision: 1,
                            configuration: {
                                definitionId: seed.original.definitionId,
                                definitionDigest: seed.original.definitionDigest,
                                enabled: false,
                                delivery: seed.original.delivery,
                            },
                        },
                        { authority: "source" },
                    ),
                ).toMatchObject({ kind: "success", output: { revision: 2 } });
                const before = await db
                    .collection("event_subscriptions")
                    .findOne({ "record.id": "retained-native-event" });
                await applyEventSourceTransition(prepared);
                expect(
                    await db.collection("event_subscriptions").findOne({ "record.id": "retained-native-event" }),
                ).toEqual(before);
            } finally {
                lease.release();
            }
            await f.reopen();
            expect(
                await db
                    .collection("workflow_runs")
                    .countDocuments({ "receipt.deliveryId": original.deliveries[0].id }),
            ).toBe(1);
        } finally {
            try {
                await closeFixture?.();
            } finally {
                await mongo.close();
            }
        }
    },
    240_000,
);

import { expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { legacyEventState } from "./fixture";
import { prepareEventSourceTransition } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/events";
import { parseEventSourcePlan } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/events/plan";
import { readEventRow } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/events/read";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "offline Event review refuses unknown recipients, foreign scope, invalid paths, stopped-writer loss and oversized records without business writes",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url, async (context) => {
                const seeded = await legacyEventState(context);
                let stopped = true;
                const gate = async () => {
                    if (!stopped) {
                        throw new Error("TEST_WRITERS_ACTIVE");
                    }
                };
                const prepare = () =>
                    prepareEventSourceTransition(context.db, context.proposal, context.snapshot, gate, () =>
                        new Date().toISOString(),
                    );
                const plan = await prepare();
                const records = context.db.collection("event_subscriptions");
                const original = (await records.findOne({ "record.id": "retained-native-event" }))!;
                const restore = async () => {
                    await records.replaceOne({ _id: original._id }, original);
                };
                const snapshot = await context.db.collection("domain_event_outbox").findOne({});
                for (const [field, value] of [
                    ["record.target.accountId", "foreign"],
                    ["record.owner.siteId", "foreign"],
                    ["record.target.digest", `sha256:${"f".repeat(64)}`],
                ] as const) {
                    await records.updateOne({ _id: original._id }, { $set: { [field]: value } });
                    await expect(prepare()).rejects.toThrow("SYSTEM_EVENT_SOURCE");
                    expect(await context.db.collection("cms_source_event_transitions").countDocuments()).toBe(0);
                    expect(await context.db.collection("domain_event_outbox").findOne({})).toEqual(snapshot);
                    await restore();
                }
                expect(() =>
                    parseEventSourcePlan(context.proposal, {
                        ...plan.plan,
                        locations: plan.plan.locations.map((location, index) =>
                            index === 0 ? { ...location, path: "record.deliveries.$[].subscription.target" } : location,
                        ),
                    }),
                ).toThrow("LOCATION_INVALID");
                stopped = false;
                await expect(prepare()).rejects.toThrow("TEST_WRITERS_ACTIVE");
                stopped = true;
                await expect(
                    prepareEventSourceTransition(
                        context.db,
                        { ...context.proposal, instanceId: "foreign" },
                        context.snapshot,
                        gate,
                        () => new Date().toISOString(),
                    ),
                ).rejects.toThrow();
                await expect(
                    prepareEventSourceTransition(
                        context.db,
                        { ...context.proposal, expectedSnapshotDigest: `sha256:${"f".repeat(64)}` },
                        context.snapshot,
                        gate,
                        () => new Date().toISOString(),
                    ),
                ).rejects.toThrow("SNAPSHOT_CHANGED");
                await records.updateOne(
                    { _id: original._id },
                    { $set: { unrelatedOversizedData: "x".repeat(5 * 1024 * 1024) } },
                );
                const replies: number[] = [];
                const capture = (event: { commandName: string; reply: { cursor?: { ns?: string } } }) => {
                    if (
                        event.commandName === "find" &&
                        event.reply.cursor?.ns === `${context.db.databaseName}.event_subscriptions`
                    ) {
                        replies.push(Buffer.byteLength(JSON.stringify(event.reply)));
                    }
                };
                mongo.client.on("commandSucceeded", capture);
                try {
                    await expect(
                        readEventRow(mongo.client.db(context.db.databaseName), "event_subscriptions", original._id),
                    ).rejects.toThrow("RECORD_CORRUPT");
                    expect(replies).toHaveLength(1);
                    expect(replies[0]).toBeLessThan(1024);
                    await expect(prepare()).rejects.toThrow("RECORD_CORRUPT");
                } finally {
                    mongo.client.off("commandSucceeded", capture);
                }
                await restore();
                expect((await prepare()).digest).toBe(plan.digest);
                expect(await context.db.collection("cms_source_event_transitions").countDocuments()).toBe(0);
                expect(await records.findOne({ _id: original._id })).toEqual(original);
                expect(seeded.mapping.previous.accountId).toBe(context.proposal.instanceId);
            });
            closeFixture = f.close;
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

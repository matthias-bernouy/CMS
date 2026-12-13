import { expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { originParent } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/events/origins/parent";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "native Event ancestry refuses sibling Source owners sharing an installation and corrupt or foreign chains",
    async () => {
        const mongo = await contentMongo();
        try {
            const db = mongo.client.db(`source_event_parent_${crypto.randomUUID().slice(0, 8)}`);
            const owner = { siteId: "site", installationId: "shared", consumerContractId: "example/receiver" };
            await db.collection("domain_event_outbox").insertOne({
                siteId: "site",
                record: {
                    event: { causation: ["a".repeat(64)], payloadJson: "private-payload-never-read" },
                    deliveries: [{ id: "delivery", subscription: { owner, id: "subscription" } }],
                },
            });
            expect(await originParent(db, "site", "shared", "delivery", "example/receiver")).toMatchObject({
                causation: ["a".repeat(64), expect.stringMatching(/^[a-f0-9]{64}$/u)],
            });
            await expect(originParent(db, "site", "shared", "delivery", "example/sibling")).rejects.toHaveProperty(
                "code",
                "FORBIDDEN",
            );
            await expect(originParent(db, "foreign", "shared", "delivery", "example/receiver")).rejects.toHaveProperty(
                "code",
                "FORBIDDEN",
            );
            await expect(originParent(db, "site", "foreign", "delivery", "example/receiver")).rejects.toHaveProperty(
                "code",
                "FORBIDDEN",
            );
            await db
                .collection("domain_event_outbox")
                .updateOne({ siteId: "site" }, { $set: { "record.event.causation": ["bad"] } });
            await expect(originParent(db, "site", "shared", "delivery", "example/receiver")).rejects.toHaveProperty(
                "code",
                "INVALID_INPUT",
            );
            await db.collection("domain_event_outbox").insertOne({
                siteId: "$site",
                record: {
                    event: { causation: [] },
                    deliveries: [
                        {
                            id: "$delivery",
                            subscription: {
                                id: "literal",
                                owner: {
                                    siteId: "$site",
                                    installationId: "$shared",
                                    consumerContractId: "example/receiver",
                                },
                            },
                        },
                    ],
                },
            });
            expect(
                (await originParent(db, "$site", "$shared", "$delivery", "example/receiver")).causation,
            ).toHaveLength(1);
            await db.collection("domain_event_outbox").updateOne(
                { siteId: "site" },
                {
                    $set: {
                        "record.event.causation": [],
                        "record.event.payloadJson": "p".repeat(8 * 1024 * 1024),
                    },
                },
            );
            const replySizes: number[] = [];
            const capture = (event: { commandName: string; reply: { cursor?: { ns?: string } } }) => {
                if (
                    event.commandName === "find" &&
                    event.reply.cursor?.ns === `${db.databaseName}.domain_event_outbox`
                ) {
                    replySizes.push(Buffer.byteLength(JSON.stringify(event.reply)));
                }
            };
            mongo.client.on("commandSucceeded", capture);
            try {
                expect(
                    (await originParent(db, "site", "shared", "delivery", "example/receiver")).causation,
                ).toHaveLength(1);
                await db.collection("domain_event_outbox").updateOne(
                    { siteId: "site" },
                    {
                        $set: {
                            "record.event.initiator": { kind: "user", reference: "x".repeat(9000) },
                        },
                    },
                );
                await expect(originParent(db, "site", "shared", "delivery", "example/receiver")).rejects.toHaveProperty(
                    "code",
                    "FORBIDDEN",
                );
                expect(replySizes).toHaveLength(2);
                expect(Math.max(...replySizes)).toBeLessThan(2048);
            } finally {
                mongo.client.off("commandSucceeded", capture);
            }
            await db.collection("domain_event_outbox").updateOne(
                { siteId: "site" },
                {
                    $set: { "record.event.causation": Array(32).fill("a".repeat(64)) },
                    $unset: { "record.event.initiator": "" },
                },
            );
            await expect(originParent(db, "site", "shared", "delivery", "example/receiver")).rejects.toHaveProperty(
                "code",
                "INVALID_INPUT",
            );
        } finally {
            await mongo.close();
        }
    },
    30_000,
);

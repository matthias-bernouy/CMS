import { suspendedEventReceiver, nativeEventMachine, nativeAccountFact } from "./fixture";
import { expect, test } from "bun:test";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary native Events publish exact Source-owned facts, preserve replay and deliver through native receivers",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            closeFixture = f.close;
            const scope = { instanceId: f.instance.id, siteId: "default" };
            const db = mongo.client.db(instanceDatabaseName(f.instance.storageKey));
            const [administrator] = await new MongoAdministratorGrantStore(db).list();
            const lease = await f.nativeHost().sourceGateway(f.instance);
            try {
                const gateway = lease.resource;
                const access = await nativeEventMachine(gateway, f.sourceCredentials, "ulvia/cms.access");
                const workflows = await nativeEventMachine(gateway, f.sourceCredentials, "ulvia/cms.workflows");
                const legacy = await db.collection("cms_contract_selections").findOne({ _id: "default" });
                expect(legacy).not.toBeNull();
                await db.collection("cms_contract_selections").deleteOne({ _id: "default" });
                try {
                    await nativeAccountFact(db, gateway, f.sourceRequests);
                    const definition = await workflows.invoke(
                        "ulvia/cms.events",
                        "sources.resolve",
                        {
                            contractId: "ulvia/cms.access",
                            eventType: "account.created",
                        },
                        { authority: "source" },
                    );
                    expect(definition).toMatchObject({ kind: "success", output: { contractId: "ulvia/cms.access" } });
                    if (definition.kind !== "success") {
                        throw new Error("Native declaration discovery failed");
                    }
                    const declared = definition.output as { definitionId: string; digest: string };
                    expect(
                        await workflows.invoke(
                            "ulvia/cms.events",
                            "subscriptions.create",
                            {
                                consumerContractId: "ulvia/cms.workflows",
                                subscriptionId: "native-events-fixture",
                                configuration: {
                                    definitionId: declared.definitionId,
                                    definitionDigest: declared.digest,
                                    enabled: true,
                                    delivery: { contractId: "ulvia/cms.workflows", capabilityId: "events.receive" },
                                },
                            },
                            { authority: "source" },
                        ),
                    ).toMatchObject({ kind: "success" });
                    await suspendedEventReceiver(db, "native-events-fixture", administrator!);
                    const input = {
                        contractId: "ulvia/cms.access",
                        eventType: "account.created",
                        occurrenceId: crypto.randomUUID(),
                        payloadJson: JSON.stringify({
                            accountRef: crypto.randomUUID(),
                            provider: "native-fixture",
                            createdAt: new Date().toISOString(),
                        }),
                    };
                    const before = f.sourceRequests.filter((path) => path === "/events/publish").length;
                    expect(before).toBeGreaterThan(0);
                    const published = await access.invoke(
                        "ulvia/cms.events",
                        "events.publish",
                        input,
                        { authority: "source" },
                        ["a".repeat(64)],
                    );
                    expect(published).toMatchObject({ kind: "success", output: { accepted: true } });
                    expect(f.sourceRequests.filter((path) => path === "/events/publish").length).toBe(before + 1);
                    expect(
                        await access.invoke("ulvia/cms.events", "events.publish", input, { authority: "source" }),
                    ).toMatchObject({
                        kind: published.kind,
                        output: published.kind === "success" ? published.output : null,
                    });
                    expect(
                        await access.invoke(
                            "ulvia/cms.events",
                            "events.publish",
                            {
                                ...input,
                                payloadJson: JSON.stringify({ ...JSON.parse(input.payloadJson), provider: "changed" }),
                            },
                            { authority: "source" },
                        ),
                    ).toMatchObject({ kind: "declared-error", errorCode: "PUBLICATION_CONFLICT" });
                    const count = await db
                        .collection("event_publications")
                        .countDocuments({ definitionId: declared.definitionId });
                    expect(
                        await access.invoke(
                            "ulvia/cms.events",
                            "events.publish",
                            {
                                ...input,
                                contractId: "ulvia/cms.forms",
                                eventType: "submission.created",
                            },
                            { authority: "source" },
                        ),
                    ).toMatchObject({ kind: "declared-error", errorCode: "FORBIDDEN" });
                    expect(
                        await db
                            .collection("event_publications")
                            .countDocuments({ definitionId: declared.definitionId }),
                    ).toBe(count);
                    const target = await db
                        .collection("event_subscriptions")
                        .findOne({ "record.id": "native-events-fixture" });
                    const workflowRoute = (await gateway.routes.resolve(scope, "ulvia/cms.workflows"))!;
                    expect(target!.record.target).toMatchObject({
                        instanceId: workflowRoute.installation.installation.runtimeInstanceId,
                        digest: workflowRoute.requested.digest,
                    });
                    const expiry = Date.now() + 15000;
                    let delivered = false;
                    while (Date.now() < expiry) {
                        const record = await db
                            .collection("domain_event_outbox")
                            .findOne({ "record.deliveries.subscription.id": "native-events-fixture" });
                        if (record?.record.deliveries.some((entry: { state: string }) => entry.state === "delivered")) {
                            expect(record.record.event.causation).toEqual(["a".repeat(64)]);
                            delivered = true;
                            break;
                        }
                        await Bun.sleep(50);
                    }
                    expect(delivered).toBe(true);
                    expect(f.sourceRequests).toContain("/events/receive");
                    expect(
                        await gateway.invoker.invoke({
                            ...scope,
                            sourceId: "ulvia/cms.events",
                            capabilityId: "sources.list",
                            input: { limit: 100 },
                            actor: { kind: "administrator", subjectId: administrator! },
                        }),
                    ).toMatchObject({ kind: "success" });
                } finally {
                    if (legacy) {
                        await db.collection("cms_contract_selections").insertOne(legacy);
                    }
                }
            } finally {
                lease.release();
            }
        } finally {
            try {
                await closeFixture?.();
            } finally {
                await mongo.close();
            }
        }
    },
    180_000,
);

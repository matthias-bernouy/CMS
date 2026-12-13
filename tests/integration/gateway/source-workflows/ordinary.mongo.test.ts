import { measureQuietOrdinarySourceQuery } from "../source-host/measure";
import type { EventSubscriptionConfiguration } from "@bernouy/cms-events";
import { nativeWorkflowEvents } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/workflows/native/events";
import { expect, test } from "bun:test";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { nativeEventMachine } from "../source-events/fixture";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { definition, eventDefinition, awaitRun, forgedWorkflowRequest } from "./fixture";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary native Workflows publishes and executes a Source plan and receives actual Events without predecessor selections",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            closeFixture = f.close;
            const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
            const [administrator] = await new MongoAdministratorGrantStore(db).list();
            const scope = { instanceId: f.instance.id, siteId: "default" };
            const lease = await f.nativeHost().sourceGateway(f.instance);
            const oldSelections = db.collection("cms_contract_selections");
            const previous = await oldSelections.findOne({ _id: "default" } as never);
            try {
                const gateway = lease.resource;
                const actor = { kind: "administrator" as const, subjectId: administrator! };
                const invoke = async (capabilityId: string, input: unknown) => {
                    const result = await gateway.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.workflows",
                        capabilityId,
                        input,
                        actor,
                    });
                    expect(result).toMatchObject({ kind: "success" });
                    if (result.kind !== "success") {
                        throw new Error("Native Workflow capability failed");
                    }
                    return result.output as Record<string, unknown>;
                };
                await oldSelections.deleteOne({ _id: "default" } as never);
                const createInput = {
                    workflowId: "native-manual",
                    definitionJson: JSON.stringify(definition),
                    parametersJson: "{}",
                };
                const selected = (await gateway.routes.resolve(scope, "ulvia/cms.workflows"))!;
                const alias = await gateway.identities.getOrCreate(
                    { authorityId: selected.installation.installation.authorityId },
                    administrator!,
                );
                await forgedWorkflowRequest(f, gateway, "definitions.create", "/definitions/create", createInput, {
                    kind: "administrator",
                    subjectId: alias,
                });
                expect(await db.collection("workflow_definitions").countDocuments({ _id: "native-manual" })).toBe(0);
                const created = await invoke("definitions.create", createInput);
                const published = await invoke("definitions.publish", {
                    workflowId: "native-manual",
                    expectedRevision: created.revision,
                });
                await invoke("runs.start", {
                    runId: "native-manual-run",
                    workflowId: "native-manual",
                    publishedRevision: published.revision,
                    inputJson: "{}",
                });
                await awaitRun(db, { _id: "native-manual-run" });
                expect(await invoke("runs.get", { runId: "native-manual-run", includeResult: true })).toMatchObject({
                    status: "succeeded",
                    resultJson: "true",
                });
                expect(
                    await gateway.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.content",
                        capabilityId: "pages.list",
                        input: {},
                        actor,
                    }),
                ).toMatchObject({ kind: "success" });
                expect(f.sourceRequests).toContain("/pages/list");
                let requestCount = 0;
                const cost = await measureQuietOrdinarySourceQuery(f.client, db.databaseName, async () => {
                    const before = f.sourceRequests.length;
                    await invoke("runs.get", { runId: "native-manual-run", includeResult: true });
                    requestCount = f.sourceRequests.length - before;
                });
                expect(cost).toMatchObject({ writes: 0, sourceMetadata: 0 });
                console.info("native-workflow.cost", JSON.stringify({ ...cost, sourceRequests: requestCount }));
                const eventDraft = await invoke("definitions.create", {
                    workflowId: "native-event",
                    definitionJson: JSON.stringify(eventDefinition),
                    parametersJson: "{}",
                });
                const eventPlan = await invoke("definitions.publish", {
                    workflowId: "native-event",
                    expectedRevision: eventDraft.revision,
                });
                const trigger = await invoke("triggers.create", {
                    triggerId: "native-event-trigger",
                    workflowId: "native-event",
                    publishedRevision: eventPlan.revision,
                });
                expect(trigger).toMatchObject({ state: "active", subscriptionRevision: 1 });
                expect(f.sourceRequests).toContain("/subscriptions/create");
                const workflows = await nativeEventMachine(gateway, f.sourceCredentials, "ulvia/cms.workflows");
                const event = await workflows.invoke(
                    "ulvia/cms.events",
                    "sources.resolve",
                    { contractId: "ulvia/cms.access", eventType: "account.created" },
                    { authority: "source" },
                );
                if (event.kind !== "success") {
                    throw new Error("Native event declaration is unavailable");
                }
                const metadata = event.output as {
                    definitionId: string;
                    installationId: string;
                    version: string;
                    digest: string;
                };
                const eventsClient = nativeWorkflowEvents(workflows);
                const subscription = await workflows.invoke(
                    "ulvia/cms.events",
                    "subscriptions.get",
                    { consumerContractId: "ulvia/cms.workflows", subscriptionId: "native-event-trigger" },
                    { authority: "source" },
                );
                if (subscription.kind !== "success") {
                    throw new Error("Native subscription is unavailable");
                }
                const configuration = (subscription.output as { configuration: EventSubscriptionConfiguration })
                    .configuration;
                const createsBefore = f.sourceRequests.filter((path) => path === "/subscriptions/create").length;
                expect(await eventsClient.subscriptions.ensure("native-event-trigger", configuration, 0)).toEqual({
                    revision: 1,
                });
                expect(f.sourceRequests.filter((path) => path === "/subscriptions/create")).toHaveLength(createsBefore);
                await expect(
                    eventsClient.subscriptions.ensure("native-event-trigger", { ...configuration, enabled: false }, 0),
                ).rejects.toHaveProperty("code", "TRIGGER_CONFLICT");
                const occurredAt = new Date().toISOString();
                await forgedWorkflowRequest(
                    f,
                    gateway,
                    "events.receive",
                    "/events/receive",
                    {
                        format: "ulvia-event/v1",
                        occurrenceId: "forged-event",
                        deliveryId: "forged-delivery",
                        subscriptionId: "native-event-trigger",
                        subscriptionRevision: 1,
                        consumerContractId: "ulvia/cms.workflows",
                        occurredAt,
                        source: {
                            installationId: metadata.installationId,
                            contractId: "ulvia/cms.access",
                            definitionId: metadata.definitionId,
                            eventType: "account.created",
                            version: metadata.version,
                            digest: metadata.digest,
                        },
                    },
                    { kind: "system", serviceId: "cms-events-delivery" },
                );
                expect(
                    await db.collection("workflow_runs").countDocuments({ "receipt.deliveryId": "forged-delivery" }),
                ).toBe(0);
                const access = await nativeEventMachine(gateway, f.sourceCredentials, "ulvia/cms.access");
                expect(
                    await access.invoke(
                        "ulvia/cms.events",
                        "events.publish",
                        {
                            contractId: "ulvia/cms.access",
                            eventType: "account.created",
                            occurrenceId: "native-workflow-event",
                            payloadJson: JSON.stringify({
                                accountRef: crypto.randomUUID(),
                                provider: "native-fixture",
                                createdAt: occurredAt,
                            }),
                        },
                        { authority: "source" },
                    ),
                ).toMatchObject({ kind: "success" });
                await awaitRun(db, { workflowId: "native-event", status: { $ne: "receipt" } });
                expect(f.sourceRequests).toContain("/events/receive");
                expect(
                    await invoke("triggers.delete", { triggerId: trigger.id, expectedRevision: trigger.revision }),
                ).toEqual({ deleted: true });
                const deletesBefore = f.sourceRequests.filter((path) => path === "/subscriptions/delete").length;
                await eventsClient.subscriptions.remove("native-event-trigger");
                expect(f.sourceRequests.filter((path) => path === "/subscriptions/delete")).toHaveLength(deletesBefore);
            } finally {
                if (previous) {
                    await oldSelections.insertOne(previous);
                }
                lease.release();
            }
            await f.reopen();
            const reopened = await f.nativeHost().sourceGateway(f.instance);
            try {
                expect(
                    await reopened.resource.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.workflows",
                        capabilityId: "runs.get",
                        input: { runId: "native-manual-run", includeResult: true },
                        actor: { kind: "administrator", subjectId: administrator! },
                    }),
                ).toMatchObject({ kind: "success", output: { status: "succeeded", resultJson: "true" } });
            } finally {
                reopened.release();
            }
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

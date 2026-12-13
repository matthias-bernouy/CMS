import { expect, spyOn, test } from "bun:test";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import type { SourceSelectionSummary, SourceInstallationSummary } from "@bernouy/repository/sources/runtime";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { awaitRun } from "../source-workflows/fixture";
import { awaitPublication, draft, formWorkflow } from "./fixture";
import { assertFormRefusals } from "./refusals";
import { measureQuietOrdinarySourceQuery } from "../source-host/measure";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary native Forms retains an initiator proof across restart and publishes typed answers through Events and Workflows",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        let restoreFetch: (() => void) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            closeFixture = f.close;
            const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
            const [administrator] = await new MongoAdministratorGrantStore(db).list();
            const scope = { instanceId: f.instance.id, siteId: "default" };
            const actor = { kind: "administrator" as const, subjectId: administrator! };
            let lease = await f.nativeHost().sourceGateway(f.instance);
            const invoke = async (sourceId: string, capabilityId: string, input: unknown, anonymous = false) => {
                const result = await lease.resource.invoker.invoke({
                    ...scope,
                    sourceId,
                    capabilityId,
                    input,
                    actor: anonymous ? { kind: "anonymous" } : actor,
                });
                expect(result).toMatchObject({ kind: "success" });
                if (result.kind !== "success") {
                    throw new Error("Native Forms journey capability failed");
                }
                return result.output as Record<string, unknown>;
            };
            const oldSelections = db.collection("cms_contract_selections");
            const previous = await oldSelections.findOne({ _id: "default" } as never);
            try {
                await oldSelections.deleteOne({ _id: "default" } as never);
                const available = await invoke("ulvia/cms.installations", "sources.installations.list", {
                    sourceId: "ulvia/cms.forms",
                    limit: 1,
                });
                const forms = (available.items as SourceInstallationSummary[])[0]!;
                const selected = (await invoke(
                    "ulvia/cms.installations",
                    "sources.selections.get",
                    {},
                )) as unknown as SourceSelectionSummary;
                await invoke("ulvia/cms.installations", "sources.selections.replace", {
                    expectedRevision: selected.revision,
                    selections: [
                        ...selected.selections,
                        {
                            sourceId: forms.sourceId,
                            version: forms.version,
                            digest: forms.digest,
                            installationId: forms.installationId,
                        },
                    ],
                    grants: selected.grants,
                });
                const formId = crypto.randomUUID();
                await invoke("ulvia/cms.forms", "forms.create-v2", { formId, draft });
                await invoke("ulvia/cms.forms", "forms.publish-v2", { formId, expectedRevision: 1 });
                await invoke("ulvia/cms.forms", "forms.set-availability-v2", {
                    formId,
                    expectedRevision: 2,
                    availability: "open",
                });
                const cost = await measureQuietOrdinarySourceQuery(f.client, db.databaseName, async () => {
                    await invoke("ulvia/cms.forms", "forms.get-public-definition-v2", { formId }, true);
                });
                expect(cost).toMatchObject({ writes: 0, sourceMetadata: 0 });
                console.info("native-forms.definition.cost", JSON.stringify(cost));
                const workflow = await invoke("ulvia/cms.workflows", "definitions.create", {
                    workflowId: "native-form",
                    definitionJson: JSON.stringify(formWorkflow(formId)),
                    parametersJson: "{}",
                });
                const published = await invoke("ulvia/cms.workflows", "definitions.publish", {
                    workflowId: "native-form",
                    expectedRevision: workflow.revision,
                });
                const trigger = await invoke("ulvia/cms.workflows", "triggers.create", {
                    triggerId: "native-form-trigger",
                    workflowId: "native-form",
                    publishedRevision: published.revision,
                });
                expect(trigger.state).toBe("active");
                const input = {
                    formId,
                    formVersion: 1,
                    attemptId: crypto.randomUUID(),
                    answers: [{ fieldId: "message", kind: "text", text: "Typed native answer" }],
                };
                await assertFormRefusals(f, lease.resource, db, administrator!, input);
                const send = globalThis.fetch;
                const intercepted = spyOn(globalThis, "fetch").mockImplementation((request, options) => {
                    const url = new URL(request instanceof Request ? request.url : String(request));
                    if (url.pathname === "/events/publish") {
                        throw new Error("Fixture Events unavailable");
                    }
                    return send(request, options);
                });
                restoreFetch = () => intercepted.mockRestore();
                expect(await invoke("ulvia/cms.forms", "forms.submit-v2", input)).toEqual({
                    received: true,
                    receiptId: input.attemptId,
                });
                await awaitPublication(db, input.attemptId, false);
                const captureCount = f.sourceRequests.filter((path) => path === "/initiators/capture").length;
                expect(captureCount).toBe(1);
                expect(await invoke("ulvia/cms.forms", "forms.submit-v2", input)).toEqual({
                    received: true,
                    receiptId: input.attemptId,
                });
                expect(f.sourceRequests.filter((path) => path === "/initiators/capture")).toHaveLength(captureCount);
                expect(await db.collection("form_submissions").countDocuments()).toBe(1);
                restoreFetch();
                restoreFetch = undefined;
                if (previous) {
                    await oldSelections.insertOne(previous);
                }
                lease.release();
                await f.reopen();
                lease = await f.nativeHost().sourceGateway(f.instance);
                await oldSelections.deleteOne({ _id: "default" } as never);
                await awaitPublication(db, input.attemptId, true);
                await awaitRun(db, { workflowId: "native-form", status: { $ne: "receipt" } });
                const delivered = await db
                    .collection("domain_event_outbox")
                    .findOne(
                        { "record.deliveries.subscription.id": "native-form-trigger" },
                        { projection: { "record.event.initiator.kind": 1, "record.event.schemas": 1 } },
                    );
                expect(delivered?.record.event.initiator.kind).toBe("user");
                expect(delivered?.record.event.schemas).toContainEqual(
                    expect.objectContaining({ resourceId: formId, version: "1" }),
                );
                const pages = await invoke("ulvia/cms.content", "pages.list", {});
                expect(JSON.stringify(pages)).toContain("Typed native answer");
                await invoke("ulvia/cms.workflows", "triggers.delete", {
                    triggerId: trigger.id,
                    expectedRevision: trigger.revision,
                });
                await invoke("ulvia/cms.forms", "forms.submit-v2", { ...input, attemptId: crypto.randomUUID() }, true);
                expect(await db.collection("form_submissions").countDocuments()).toBe(2);
            } finally {
                if (previous && !(await oldSelections.findOne({ _id: "default" } as never))) {
                    await oldSelections.insertOne(previous);
                }
                lease.release();
            }
        } finally {
            restoreFetch?.();
            try {
                await closeFixture?.();
            } finally {
                await mongo.close();
            }
        }
    },
    240_000,
);

import { expect, test } from "bun:test";
import { MongoContentRepository } from "@bernouy/content/mongo";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "./fixture";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary native Content validates and renders selected Source queries without aggregate selections",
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
            const selections = db.collection("cms_contract_selections");
            const previous = await selections.findOne({ _id: "default" } as never);
            try {
                // Fixture-owned code artifact, not a prefabricated collection or an alternate public write path.
                const raw = new MongoContentRepository(db);
                await raw.createBloc({
                    id: "native-source-query",
                    name: "Source query",
                    group: "Fixture",
                    description: "Selected Source API validation",
                    kind: "component",
                    ownership: { kind: "code-managed" },
                    root: { accepts: ["div"] },
                    viewJS: "cmsRuntime.registerBloc('native-source-query', { mount() {} })",
                    markupHTML: "<slot></slot>",
                    slots: { "": { accepts: [{ kind: "native-element", accepts: ["span"] }] } },
                });
                await selections.deleteOne({ _id: "default" } as never);
                const invoke = (capabilityId: string, input: unknown, anonymous = false) =>
                    lease.resource.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.content",
                        capabilityId,
                        input,
                        actor: anonymous ? { kind: "anonymous" } : { kind: "administrator", subjectId: administrator! },
                    });
                const created = await invoke("pages.create", {
                    path: "/native-query",
                    title: "Native query",
                    content: `<div cms-bloc="native-source-query"><span cms-query="ulvia/cms.access:resolve-actor as website">
                        <span cms-match="website.outcome.kind">
                            <span cms-case='"none"'>Native query</span><span cms-case='"success"'>Ready</span>
                            <span cms-case='"failure"'>Unavailable</span><span cms-case='"error"'>
                                <span cms-match="website.outcome.code"><span cms-case='"CORE_UNAVAILABLE"'>Error</span></span>
                            </span>
                        </span></span></div>`,
                });
                expect(created).toMatchObject({ kind: "success", output: { path: "/native-query" } });
                if (created.kind !== "success") {
                    throw new Error("Native Page creation failed");
                }
                const page = created.output as { id: string; revision: number };
                const before = await db.collection("pages").countDocuments();
                const pageContent = (await raw.getPage("/native-query"))!.content;
                expect(
                    await invoke("pages.create", {
                        path: "/missing-source",
                        title: "Refused",
                        content: pageContent.replace("ulvia/cms.access:resolve-actor", "missing/source:read"),
                    }),
                ).toMatchObject({ kind: "declared-error", errorCode: "INVALID_PAGE" });
                expect(await db.collection("pages").countDocuments()).toBe(before);
                expect(await raw.getPage("/missing-source")).toBeNull();
                expect(
                    await invoke("pages.publish", { id: page.id, visible: true, expectedRevision: page.revision }),
                ).toMatchObject({ kind: "success" });
                const description = await lease.resource.invoker.invoke({
                    ...scope,
                    sourceId: "ulvia/cms.installations",
                    capabilityId: "capabilities.describe",
                    input: { contractId: "ulvia/cms.content" },
                    actor: { kind: "administrator", subjectId: administrator! },
                });
                expect(description).toMatchObject({
                    kind: "success",
                    output: {
                        found: true,
                        capabilities: expect.arrayContaining([expect.objectContaining({ id: "site.get" })]),
                    },
                });
                const descriptionsBefore = f.sourceRequests.filter((path) => path === "/capabilities/describe").length;
                const rendered = await invoke(
                    "delivery.resolve-resource",
                    { path: "/native-query", method: "GET", query: [] },
                    true,
                );
                expect(rendered.kind).toBe("binary");
                if (rendered.kind !== "binary") {
                    throw new Error("Native Page rendering failed");
                }
                const html = await new Response(rendered.stream).text();
                expect(html).toContain("Native query");
                expect(html).toContain("ulvia/cms.access:resolve-actor");
                expect(html).not.toContain("maintenance");
                expect(f.sourceRequests.filter((path) => path === "/capabilities/describe").length).toBe(
                    descriptionsBefore + 1,
                );
                const warm = await invoke(
                    "delivery.resolve-resource",
                    { path: "/native-query", method: "GET", query: [] },
                    true,
                );
                expect(warm.kind).toBe("binary");
                if (warm.kind === "binary") {
                    await new Response(warm.stream).text();
                }
                expect(f.sourceRequests.filter((path) => path === "/capabilities/describe").length).toBe(
                    descriptionsBefore + 1,
                );
                const selected = (await lease.resource.selections.get(scope))!;
                await lease.resource.selections.replace(scope, selected.selections, selected.revision, selected.grants);
                const refreshed = await invoke(
                    "delivery.resolve-resource",
                    { path: "/native-query", method: "GET", query: [] },
                    true,
                );
                expect(refreshed.kind).toBe("binary");
                if (refreshed.kind === "binary") {
                    await new Response(refreshed.stream).text();
                }
                expect(f.sourceRequests.filter((path) => path === "/capabilities/describe").length).toBe(
                    descriptionsBefore + 2,
                );
            } finally {
                // Aggregate startup is a separate pending cutover; restore only this fixture's removed document.
                if (previous) {
                    await selections.insertOne(previous);
                }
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

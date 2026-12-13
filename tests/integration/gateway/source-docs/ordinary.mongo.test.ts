import { expect, test } from "bun:test";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import type { SourceSelectionSummary } from "@bernouy/repository/sources/runtime";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { measureQuietOrdinarySourceQuery } from "../source-host/measure";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary native documentation reads exact Source digests without predecessor selections and fences selection changes",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            closeFixture = f.close;
            const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
            const [administrator] = await new MongoAdministratorGrantStore(db).list();
            const scope = { instanceId: f.instance.id, siteId: "default" };
            const actor = { kind: "administrator" as const, subjectId: administrator! };
            const lease = await f.nativeHost().sourceGateway(f.instance);
            const gateway = lease.resource;
            const invoke = (capabilityId: string, input: unknown, anonymous = false) =>
                gateway.invoker.invoke({
                    ...scope,
                    sourceId: "ulvia/cms.installations",
                    capabilityId,
                    input,
                    actor: anonymous ? { kind: "anonymous" } : actor,
                });
            const old = db.collection("cms_contract_selections");
            const previous = await old.findOne({ _id: "default" } as never);
            try {
                await old.deleteOne({ _id: "default" } as never);
                const search = await invoke("documentation.search", {
                    query: "Source",
                    contractId: "ulvia/cms.installations",
                    limit: 5,
                });
                expect(search).toMatchObject({ kind: "success" });
                if (search.kind !== "success") {
                    throw new Error("Native documentation search failed");
                }
                const [hit] = (
                    search.output as {
                        results: { reference: { contractId: string; releaseDigest: string; path: string } }[];
                    }
                ).results;
                expect(hit).toBeDefined();
                const route = (await gateway.routes.resolve(scope, "ulvia/cms.installations"))!;
                const reference = hit!.reference;
                expect(reference.releaseDigest).toBe(route.requested.digest);
                expect(await invoke("documentation.get", { reference })).toMatchObject({
                    kind: "success",
                    output: { reference, content: expect.stringContaining("# ") },
                });
                await expect(invoke("documentation.get", { reference }, true)).rejects.toHaveProperty(
                    "code",
                    "not_authorized",
                );
                const wrong = await invoke("documentation.get", {
                    reference: { ...reference, contractId: "ulvia/cms.content" },
                });
                expect(wrong).toMatchObject({ kind: "declared-error", errorCode: "REVISION_CONFLICT" });
                const selected = await invoke("sources.selections.get", {});
                if (selected.kind !== "success") {
                    throw new Error("Native selections unavailable");
                }
                const selection = selected.output as SourceSelectionSummary;
                expect(
                    await invoke("sources.selections.replace", {
                        expectedRevision: selection.revision,
                        selections: selection.selections,
                        grants: {
                            ...selection.grants,
                            denied: [
                                ...selection.grants.denied,
                                { sourceId: "ulvia/cms.installations", capabilityId: "documentation.search" },
                            ],
                        },
                    }),
                ).toMatchObject({ kind: "success" });
                await expect(invoke("documentation.search", { query: "Source" })).rejects.toHaveProperty(
                    "code",
                    "not_authorized",
                );
                expect(await invoke("documentation.get", { reference })).toMatchObject({
                    kind: "success",
                    output: { reference },
                });
                const cost = await measureQuietOrdinarySourceQuery(f.client, db.databaseName, async () => {
                    expect(await invoke("documentation.get", { reference })).toMatchObject({ kind: "success" });
                });
                expect(cost.writes).toBe(0);
                console.info("native-documentation.get.cost", JSON.stringify(cost));
                await expect(
                    gateway.invoker.invoke({
                        ...scope,
                        instanceId: "foreign",
                        sourceId: "ulvia/cms.installations",
                        capabilityId: "documentation.get",
                        input: { reference },
                        actor,
                    }),
                ).rejects.toBeDefined();
                expect(await old.countDocuments()).toBe(0);
            } finally {
                if (previous) {
                    await old.insertOne(previous);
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

import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import type { CommandStartedEvent } from "mongodb";
import { CatalogueSourceRouteResolver, SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { MongoSourceInstallationStore, MongoSourceSelectionStore } from "@bernouy/repository/sources/runtime/mongo";
import { CatalogueSourceSelectionDependencies } from "@bernouy/repository/sources/runtime";
import { nativeStateFixture } from "../../../packages/platform/sources/tests/native/fixture";
import { contentMongo } from "../content/mongo";
import { createSourceHttpHandler } from "@bernouy/cms-gateway/source/http";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "native Mongo Source route execution state",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);

        test("actual native stores route without predecessor catalogues and warm reads are metadata-bounded", async () => {
            const db = mongo.client.db(`source_routes_${crypto.randomUUID()}`);
            const f = await nativeStateFixture();
            let now = "2026-12-12T00:00:00Z";
            const clock = () => now;
            const scope = { instanceId: f.installation.instanceId, siteId: f.installation.siteId };
            const sources = new MongoSourceCatalogue(db);
            await sources.init();
            await sources.publish(f.source);
            const catalogue = {
                get: sources.get.bind(sources),
                isSelectable: async (id: string, version: string) => Boolean(await sources.get(id, version)),
            };
            const installations = new MongoSourceInstallationStore(db, scope, catalogue, clock);
            await installations.init();
            const { format, status, approval, createdAt, updatedAt, ...fields } = f.installation;
            await installations.approve({
                candidate: { ...fields, source: approval.source },
                report: f.report,
                preparedAt: now,
                approvedBy: approval.approvedBy,
            });
            const selections = new MongoSourceSelectionStore(
                db,
                scope,
                new CatalogueSourceSelectionDependencies(catalogue, installations),
                clock,
            );
            const selected = [{ ...scope, ...f.report.source, installationId: f.installation.id }];
            const grants = { default: "allow-selected" as const, denied: [] };
            await selections.replace(scope, selected, 0, grants);
            now = "2026-12-12T00:00:01Z";
            const resolver = new CatalogueSourceRouteResolver({
                scope,
                sources: new MongoSourceCatalogue(db),
                selections,
                installations,
                now: clock,
            });
            const queries: Record<string, any>[] = [];
            const started = (event: CommandStartedEvent) => {
                if (event.command.find && event.command.$db === db.databaseName) {
                    queries.push(event.command);
                }
            };
            mongo.client.on("commandStarted", started);
            try {
                const first = (await resolver.resolve(scope, f.report.source.sourceId))!;
                expect(first.source.digest).toBe(f.source.digest);
                expect(first.installation.installation.authorityId).toBe(f.installation.authorityId);
                expect(queries.filter((query) => query.find === "cms_source_selections")).toHaveLength(4);
                expect(queries.filter((query) => query.find === "cms_source_installations")).toHaveLength(3);
                queries.length = 0;
                const warm = (await resolver.resolve(scope, f.report.source.sourceId))!;
                expect(queries).toHaveLength(5);
                expect(
                    queries
                        .filter((query) => query.find === "cms_source_selections")
                        .every((query) => !query.projection.canonicalJson),
                ).toBe(true);
                expect(
                    queries.filter(
                        (query) => query.find === "cms_source_installations" && query.projection.canonicalJson,
                    ),
                ).toHaveLength(1);
                expect(queries.every((query) => !/contract|provider|asset/u.test(query.find))).toBe(true);
                queries.length = 0;
                const gateway = new SourceCapabilityGateway({
                    scope,
                    routes: resolver,
                    authorize: async () => true,
                    transport: {
                        sendForGateway: async (request) => {
                            await request.authorizeDispatch();
                            request.onDispatch();
                            return { output: true };
                        },
                    },
                });
                expect(
                    await gateway.invoke({
                        ...scope,
                        sourceId: f.source.release.sourceId,
                        capabilityId: "notes.available",
                        actor: { kind: "anonymous" },
                        input: {},
                    }),
                ).toMatchObject({ kind: "success", output: true });
                expect(queries).toHaveLength(11);
                expect(queries.filter((query) => query.find === "cms_source_selections")).toHaveLength(5);
                expect(queries.filter((query) => query.find === "cms_source_installations")).toHaveLength(6);
                expect(queries.every((query) => !/contract|provider|asset|releases/u.test(query.find))).toBe(true);
                queries.length = 0;
                const http = createSourceHttpHandler({
                    scope,
                    routes: resolver,
                    invoker: gateway,
                    authenticate: async () => ({ actor: { kind: "anonymous" } }),
                });
                const response = await http(new Request("https://cms.test/.cms/call/example/notes/available"));
                expect(response.status).toBe(200);
                expect(await response.json()).toBe(true);
                expect(queries).toHaveLength(23);
                expect(queries.filter((query) => query.find === "cms_source_selections")).toHaveLength(10);
                expect(queries.filter((query) => query.find === "cms_source_installations")).toHaveLength(13);
                expect(
                    queries.filter(
                        (query) => query.find === "cms_source_installations" && query.projection.canonicalJson,
                    ),
                ).toHaveLength(3);
                expect(queries.every((query) => !/contract|provider|asset|releases/u.test(query.find))).toBe(true);
                queries.length = 0;
                await expect(
                    resolver.resolve({ ...scope, instanceId: "foreign-cms" }, f.source.release.sourceId),
                ).rejects.toThrow();
                expect(queries).toEqual([]);
                const reference = { ...scope, sourceId: f.source.release.sourceId, installationId: f.installation.id };
                await installations.recordObservation(reference, 1, { ...f.report, status: "unavailable" });
                expect(await resolver.isCurrent(warm)).toBe(false);
                await expect(resolver.resolve(scope, f.source.release.sourceId)).rejects.toHaveProperty(
                    "code",
                    "not_ready",
                );
                await installations.recordObservation(reference, 2, f.report);
                const restored = (await resolver.resolve(scope, f.source.release.sourceId))!;
                await selections.replace(scope, selected, 1, {
                    ...grants,
                    denied: [{ sourceId: f.source.release.sourceId, capabilityId: "notes.available" }],
                });
                expect(await resolver.isCurrent(restored)).toBe(false);
                expect((await resolver.resolve(scope, f.source.release.sourceId))!.grants.denied).toHaveLength(1);
            } finally {
                mongo.client.off("commandStarted", started);
                await db.dropDatabase();
            }
        });
    },
);

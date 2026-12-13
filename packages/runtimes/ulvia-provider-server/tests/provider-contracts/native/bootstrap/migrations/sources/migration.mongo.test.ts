import { sourceExecutionStores } from "../../../../../../src/maintenance/forms/stores";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { contentMongo } from "../../../../../../../../../tests/integration/content/mongo";
import { releaseMaintenancePlan, applyReleaseMaintenance } from "../../../../../../src/maintenance/system/release";
import { readInstalledExecution } from "../../../../../../src/runtime/instances/system/execution/installed";
import { ProviderExecutionSupport } from "../../../../../../src/runtime/instances/system/execution/validation/support";
import { sourceMigrationFixture } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("explicit unified Source migration", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);
    test("five isolated demos retain authority, selections, keyed receipts and business bytes after migration and reopening", async () => {
        const sites = [];
        try {
            for (let index = 0; index < 5; index++) {
                const site = await sourceMigrationFixture(mongo.client, index);
                sites.push(site);
                await site.db.collection("preserved_demo_state").insertOne({
                    site: site.instance.id,
                    page: { path: "/demo", html: `<p>Site ${index}</p>` },
                    file: new Uint8Array([0, index, 255]),
                    receipt: { key: `same-key-${index}`, status: "succeeded", result: { id: `result:${index}` } },
                });
            }
            const first = sites[0]!;
            const before = await Promise.all(
                sites.map(async (site) => ({
                    selections: await site.stores.selections.get("default"),
                    installations: await site.stores.installations.list("default"),
                    business: await site.db.collection("preserved_demo_state").find({}).toArray(),
                })),
            );
            for (const site of sites) {
                await expect(
                    readInstalledExecution(site.instance, site.stores, new ProviderExecutionSupport(), site.endpoint),
                ).rejects.toThrow("explicit unified-sources migration");
            }
            const plan = await releaseMaintenancePlan(mongo.client, first.artifacts, first.bootstrap, first.endpoint);
            expect(plan.instances).toBe(5);
            expect(plan.migrations).toEqual(["unified-sources-v1"]);
            await expect(
                applyReleaseMaintenance(
                    mongo.client,
                    first.artifacts,
                    first.bootstrap,
                    first.endpoint,
                    "0".repeat(64),
                    { forms: async () => {}, system: async () => {} },
                ),
            ).rejects.toThrow("PLAN_CHANGED");
            expect(await first.stores.sourceReleases.page({ limit: 1 })).toEqual({ items: [] });
            const exports: unknown[] = [];
            await applyReleaseMaintenance(mongo.client, first.artifacts, first.bootstrap, first.endpoint, plan.digest, {
                forms: async () => {
                    throw new Error("No Forms data migration expected");
                },
                system: async (value) => {
                    exports.push(value);
                },
            });
            expect(exports).toHaveLength(5);
            for (const [index, site] of sites.entries()) {
                const current = (await site.registry.get(site.instance.id))!;
                expect(current.status).toBe(site.instance.status);
                expect(current.systemPlan?.format).toBe("ulvia-source/v1");
                for (let restart = 0; restart < 2; restart++) {
                    const execution = await readInstalledExecution(
                        current,
                        sourceExecutionStores(site.db),
                        new ProviderExecutionSupport(),
                        site.endpoint,
                    );
                    expect(execution.plan.sources).toHaveLength(execution.plan.contracts.length);
                }
                const selections = await sourceExecutionStores(site.db).selections.get("default");
                expect(selections?.grants).toEqual(before[index]!.selections?.grants);
                expect(
                    selections?.plan.selections.map(({ contractId, installationId }) => ({
                        contractId,
                        installationId,
                    })),
                ).toEqual(
                    before[index]!.selections?.plan.selections.map(({ contractId, installationId }) => ({
                        contractId,
                        installationId,
                    })),
                );
                const installations = await sourceExecutionStores(site.db).installations.list("default");
                expect(
                    installations.map(({ installation }) => ({
                        id: installation.id,
                        accountId: installation.accountId,
                        providerTokenRef: installation.providerTokenRef,
                        gatewayTokenRef: installation.gatewayTokenRef,
                    })),
                ).toEqual(
                    before[index]!.installations.map(({ installation }) => ({
                        id: installation.id,
                        accountId: installation.accountId,
                        providerTokenRef: installation.providerTokenRef,
                        gatewayTokenRef: installation.gatewayTokenRef,
                    })),
                );
                expect(await site.db.collection("preserved_demo_state").find({}).toArray()).toEqual(
                    before[index]!.business,
                );
            }
            await expect(
                readInstalledExecution(
                    (await sites[1]!.registry.get(sites[1]!.instance.id))!,
                    first.stores,
                    new ProviderExecutionSupport(),
                    first.endpoint,
                ),
            ).rejects.toThrow("unavailable or ambiguous");
            expect(
                (await releaseMaintenancePlan(mongo.client, first.artifacts, first.bootstrap, first.endpoint))
                    .migrations,
            ).toEqual([]);
        } finally {
            for (const site of sites) {
                await site.close();
            }
        }
    }, 240_000);
});

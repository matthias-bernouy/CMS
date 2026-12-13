import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { contentMongo } from "../../../../../../../../../tests/integration/content/mongo";
import { releaseMaintenancePlan, applyReleaseMaintenance } from "../../../../../../src/maintenance/system/release";
import { readInstalledExecution } from "../../../../../../src/runtime/instances/system/execution/installed";
import { ProviderExecutionSupport } from "../../../../../../src/runtime/instances/system/execution/validation/support";
import { systemFixture } from "./fixture";
import { sourceExecutionStores } from "../../../../../../src/maintenance/forms/stores";

describe.skipIf(process.env.ULVIA_RUN_FORMS_MIGRATION_MONGO !== "1")("explicit HTTP system metadata migration", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30000);
    afterAll(async () => {
        await mongo?.close();
    }, 30000);

    test("reviewed 1.0.25 and 1.0.26 plans migrate without admitting old execution or modifying business data", async () => {
        for (const version of ["1.15.0", "2.0.0"] as const) {
            const f = await systemFixture(mongo.client, version);
            try {
                await f.db
                    .collection("preserved_business_fixture")
                    .insertOne({ value: "preserved", owner: f.instance.id });
                const before = await f.stores.selections.get("default");
                if (version === "1.15.0") {
                    expect(await f.stores.releases.get("ulvia/cms.emailer", "1.1.0")).toBeNull();
                }
                await expect(
                    readInstalledExecution(f.instance, f.stores, new ProviderExecutionSupport(), f.endpoint),
                ).rejects.toThrow();
                const plan = await releaseMaintenancePlan(mongo.client, f.artifacts, f.bootstrap, f.endpoint);
                expect(plan.migrations).toEqual(["http-system-v2", "unified-sources-v1"]);
                expect(await f.stores.selections.get("default")).toEqual(before);
                const exported: unknown[] = [];
                await expect(
                    applyReleaseMaintenance(mongo.client, f.artifacts, f.bootstrap, f.endpoint, "0".repeat(64), {
                        forms: async () => {},
                        system: async () => {},
                    }),
                ).rejects.toThrow("PLAN_CHANGED");
                expect(await f.stores.selections.get("default")).toEqual(before);
                await applyReleaseMaintenance(mongo.client, f.artifacts, f.bootstrap, f.endpoint, plan.digest, {
                    forms: async () => {},
                    system: async (value) => {
                        exported.push(value);
                    },
                });
                const instance = (await f.registry.get(f.instance.id))!;
                const current = await readInstalledExecution(
                    instance,
                    sourceExecutionStores(f.db),
                    new ProviderExecutionSupport(),
                    f.endpoint,
                );
                expect(current.plan.manifest).toEqual(f.artifacts.plan.manifest);
                expect(current.plan.contracts.find((pin) => pin.contractId === "ulvia/cms.emailer.smtp")?.version).toBe(
                    "2.0.0",
                );
                expect((await f.stores.installations.list("default"))[0]!.installation.providerTokenRef).toBe(
                    "${PROVIDER_TOKEN}",
                );
                expect(
                    await f.db.collection("preserved_business_fixture").findOne({ value: "preserved" }),
                ).toMatchObject({ owner: f.instance.id });
                expect(exported).toHaveLength(1);
                expect(
                    (await releaseMaintenancePlan(mongo.client, f.artifacts, f.bootstrap, f.endpoint)).migrations,
                ).toEqual([]);
            } finally {
                await f.close();
            }
        }
    }, 120000);

    test("a missing bundled abstract ancestor refuses without publishing or changing installed state", async () => {
        const f = await systemFixture(mongo.client, "1.15.0");
        try {
            const before = await f.stores.selections.get("default");
            const installations = await f.stores.installations.list("default");
            const incomplete = {
                ...f.artifacts,
                sources: f.artifacts.sources.filter(({ release }) => release.sourceId !== "ulvia/cms.emailer"),
            };
            await expect(releaseMaintenancePlan(mongo.client, incomplete, f.bootstrap, f.endpoint)).rejects.toThrow(
                "Migration source ancestor is missing",
            );
            expect(await f.stores.selections.get("default")).toEqual(before);
            expect(await f.stores.installations.list("default")).toEqual(installations);
            expect(await f.stores.sourceReleases.page({ limit: 1 })).toEqual({ items: [] });
        } finally {
            await f.close();
        }
    }, 60_000);

    test("published workflows tied to withdrawn exact native versions refuse without changing selections", async () => {
        const f = await systemFixture(mongo.client, "1.15.0");
        try {
            const before = await f.stores.selections.get("default");
            await f.db.collection<{ _id: string; [key: string]: unknown }>("workflow_plans").insertOne({
                _id: "workflow:retained",
                retired: false,
                targets: [
                    {
                        contractId: "ulvia/cms.access",
                        version: "1.2.0",
                        capabilityId: "get-user",
                        installationId: "installation:native",
                    },
                ],
            });
            await expect(releaseMaintenancePlan(mongo.client, f.artifacts, f.bootstrap, f.endpoint)).rejects.toThrow(
                "WORKFLOW_IN_USE",
            );
            expect(await f.stores.selections.get("default")).toEqual(before);
        } finally {
            await f.close();
        }
    }, 60000);

    test("selection changes invalidate a reviewed plan before any installation change", async () => {
        const f = await systemFixture(mongo.client, "1.15.0");
        try {
            const plan = await releaseMaintenancePlan(mongo.client, f.artifacts, f.bootstrap, f.endpoint);
            const installed = await f.stores.installations.list("default");
            await f.stores.selections.replace("default", f.selected.plan.selections, f.selected.revision, {
                default: "allow-selected",
                denied: [{ contractId: "ulvia/cms.access", capabilityId: "get-user" }],
            });
            const changed = await f.stores.selections.get("default");
            await expect(
                applyReleaseMaintenance(mongo.client, f.artifacts, f.bootstrap, f.endpoint, plan.digest, {
                    forms: async () => {},
                    system: async () => {},
                }),
            ).rejects.toThrow("PLAN_CHANGED");
            expect(await f.stores.installations.list("default")).toEqual(installed);
            expect(await f.stores.selections.get("default")).toEqual(changed);
        } finally {
            await f.close();
        }
    }, 60000);
});

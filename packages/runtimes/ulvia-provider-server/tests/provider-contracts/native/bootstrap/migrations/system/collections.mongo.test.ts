import { sourceExecutionStores } from "../../../../../../src/maintenance/forms/stores";
import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { contentMongo } from "../../../../../../../../../tests/integration/content/mongo";
import { systemFixture } from "./fixture";
import { releaseMaintenancePlan, applyReleaseMaintenance } from "../../../../../../src/maintenance/system/release";
import { collectionSourceMigrationPlan } from "../../../../../../src/maintenance/collections/sources";

test.skipIf(process.env.ULVIA_RUN_FORMS_MIGRATION_MONGO !== "1")(
    "native upgrade exports only selected Repository sources and preserves immutable archives across restart",
    async () => {
        const mongo = await contentMongo();
        const root = await mkdtemp(join(tmpdir(), "ulvia-native-documents-"));
        const f = await systemFixture(mongo.client, "2.3.0");
        try {
            const directory = join(root, f.instance.storageKey, "repository/source-snapshots/proof/ui");
            await mkdir(directory, { recursive: true });
            const sourceJson = JSON.stringify({
                files: [
                    { path: "definition.json", content: JSON.stringify({ protocol: "ulvia-collection/v1" }) },
                    {
                        path: "blocs/panel/definition.json",
                        content: JSON.stringify({
                            id: "proof--ui--panel",
                            categories: ["category"],
                            examples: ["panel"],
                            defaultExample: "panel",
                        }),
                    },
                    {
                        path: "blocs/panel/settings/definition.json",
                        content: JSON.stringify([
                            {
                                id: "tone",
                                label: "category",
                                type: "string",
                                default: "neutral",
                                control: { kind: "text" },
                            },
                        ]),
                    },
                    { path: "examples/panel/definition.json", content: JSON.stringify({ id: "panel" }) },
                    { path: "examples/panel/document.html", content: '<div cms-bloc="proof--ui--panel"></div>' },
                ],
            });
            const path = join(directory, "1.0.0.json");
            const bytes = JSON.stringify({ sourceJson, releaseDigest: `sha256:${"a".repeat(64)}` });
            await Bun.write(path, bytes);
            // Orphan files without a selected instance never become an upgrade source.
            await mkdir(join(root, "unselected/repository/source-snapshots"), { recursive: true });
            await Bun.write(join(root, "unselected/repository/source-snapshots/invalid.json"), "invalid");
            const sourcePlan = await collectionSourceMigrationPlan(mongo.client, root);
            expect(sourcePlan.sources).toBe(1);
            const plan = await releaseMaintenancePlan(mongo.client, f.artifacts, f.bootstrap, f.endpoint, root);
            expect(plan.migrations).toEqual(["unified-sources-v1", "collection-documents-v2"]);
            expect(plan.instances).toBe(1);
            const exported: unknown[] = [];
            await expect(
                applyReleaseMaintenance(
                    mongo.client,
                    f.artifacts,
                    f.bootstrap,
                    f.endpoint,
                    "0".repeat(64),
                    {
                        forms: async () => {},
                        system: async () => {},
                        collections: async (row) => {
                            exported.push(row);
                        },
                    },
                    root,
                ),
            ).rejects.toThrow("PLAN_CHANGED");
            expect(exported).toEqual([]);
            await applyReleaseMaintenance(
                mongo.client,
                f.artifacts,
                f.bootstrap,
                f.endpoint,
                plan.digest,
                {
                    forms: async () => {},
                    system: async () => {},
                    collections: async (row) => {
                        exported.push(row);
                    },
                },
                root,
            );
            expect(exported).toHaveLength(2);
            expect(exported[1]).toMatchObject({
                instanceId: f.instance.id,
                conversion: { valid: true, needsNewVersion: true },
            });
            expect(await readFile(path, "utf8")).toBe(bytes);
            expect(await collectionSourceMigrationPlan(mongo.client, root)).toEqual(sourcePlan);
            const next = await releaseMaintenancePlan(mongo.client, f.artifacts, f.bootstrap, f.endpoint, root);
            expect(next.migrations).toEqual(["collection-documents-v2"]);
            expect(await readFile(path, "utf8")).toBe(bytes);
            expect((await f.registry.get(f.instance.id))?.systemPlan?.format).toBe("ulvia-source/v1");
            const current = sourceExecutionStores(f.db);
            const selected = await current.selections.get("default");
            await current.selections.replace(
                "default",
                selected!.plan.selections.filter(({ contractId }) => contractId !== "ulvia/repository"),
                selected!.revision,
            );
            expect((await collectionSourceMigrationPlan(mongo.client, root)).sources).toBe(0);
        } finally {
            await f.close();
            await mongo.close();
            await rm(root, { recursive: true, force: true });
        }
    },
    60_000,
);

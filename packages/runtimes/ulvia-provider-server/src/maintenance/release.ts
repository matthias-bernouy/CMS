import { collectionSourceMigrationPlan, exportCollectionSourceMigration } from "./collections/sources";
import { createHash } from "node:crypto";
import type { MongoClient } from "mongodb";
import type { LoadedSystemArtifacts } from "../runtime/instances/system/artifacts";
import type { OfficialBootstrapSources } from "../runtime/instances/system/bootstrap";
import { formsMigrationPlan } from "./forms/plan";
import { applyFormsMigration } from "./forms/apply";
import { systemMigrationPlan } from "./system/plan";
import { applySystemMigration } from "./system/apply";

async function review(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    bootstrap: OfficialBootstrapSources,
    endpoint: string,
    filesDirectory?: string,
) {
    const system = await systemMigrationPlan(mongo, artifacts, bootstrap, endpoint);
    const skip = new Set(system.instanceIds);
    const forms = await formsMigrationPlan(mongo, artifacts, endpoint, skip);
    const collections = await collectionSourceMigrationPlan(mongo, filesDirectory);
    const plan = {
        schema: "ulvia.maintenance-plan/v1" as const,
        digest: createHash("sha256")
            .update(JSON.stringify({ system: system.digest, forms: forms.digest, collections: collections.digest }))
            .digest("hex"),
        instances: new Set([...system.instanceIds, ...forms.instanceIds, ...collections.instances]).size,
        forms: forms.forms,
        versions: forms.versions,
        submissions: forms.submissions,
        migrations: [
            ...(system.instances > system.sourceEpoch ? ["http-system-v2"] : []),
            ...(system.instances || forms.instances ? ["unified-sources-v1"] : []),
            ...forms.migrations,
            ...(collections.sources ? ["collection-documents-v2"] : []),
        ],
    };
    return { plan, system, forms, skip, collections };
}

export async function releaseMaintenancePlan(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    bootstrap: OfficialBootstrapSources,
    endpoint: string,
    filesDirectory?: string,
) {
    return (await review(mongo, artifacts, bootstrap, endpoint, filesDirectory)).plan;
}

export async function applyReleaseMaintenance(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    bootstrap: OfficialBootstrapSources,
    endpoint: string,
    expected: string,
    exports: {
        forms: (value: unknown) => Promise<void>;
        system: (value: unknown) => Promise<void>;
        collections?: (value: unknown) => Promise<void>;
    },
    filesDirectory?: string,
) {
    const before = await review(mongo, artifacts, bootstrap, endpoint, filesDirectory);
    if (before.plan.digest !== expected) {
        throw new Error("SYSTEM_MIGRATION_PLAN_CHANGED");
    }
    if (before.collections.sources) {
        if (!exports.collections) {
            throw new Error("COLLECTIONS_MIGRATION_EXPORT_REQUIRED");
        }
        await exportCollectionSourceMigration(mongo, filesDirectory, before.collections.digest, exports.collections);
    }
    await applySystemMigration(mongo, artifacts, bootstrap, endpoint, before.system.digest, exports.system);
    await applyFormsMigration(mongo, artifacts, bootstrap, endpoint, before.forms.digest, exports.forms, before.skip);
    return before.plan;
}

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
) {
    const system = await systemMigrationPlan(mongo, artifacts, bootstrap, endpoint);
    const skip = new Set(system.instanceIds);
    const forms = await formsMigrationPlan(mongo, artifacts, endpoint, skip);
    const plan = {
        schema: "ulvia.maintenance-plan/v1" as const,
        digest: createHash("sha256")
            .update(JSON.stringify({ system: system.digest, forms: forms.digest }))
            .digest("hex"),
        instances: system.instances + forms.instances,
        forms: forms.forms,
        versions: forms.versions,
        submissions: forms.submissions,
        migrations: [
            ...(system.instances > system.sourceEpoch ? ["http-system-v2"] : []),
            ...(system.instances || forms.instances ? ["unified-sources-v1"] : []),
            ...forms.migrations,
        ],
    };
    return { plan, system, forms, skip };
}

export async function releaseMaintenancePlan(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    bootstrap: OfficialBootstrapSources,
    endpoint: string,
) {
    return (await review(mongo, artifacts, bootstrap, endpoint)).plan;
}

export async function applyReleaseMaintenance(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    bootstrap: OfficialBootstrapSources,
    endpoint: string,
    expected: string,
    exports: { forms: (value: unknown) => Promise<void>; system: (value: unknown) => Promise<void> },
) {
    const before = await review(mongo, artifacts, bootstrap, endpoint);
    if (before.plan.digest !== expected) {
        throw new Error("SYSTEM_MIGRATION_PLAN_CHANGED");
    }
    await applySystemMigration(mongo, artifacts, bootstrap, endpoint, before.system.digest, exports.system);
    await applyFormsMigration(mongo, artifacts, bootstrap, endpoint, before.forms.digest, exports.forms, before.skip);
    return before.plan;
}

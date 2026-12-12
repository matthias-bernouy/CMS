import { sourceExecutionStores } from "../forms/stores";
import { publishContractSet } from "@bernouy/repository/contracts/catalogue";
import { importProviderManifest } from "@bernouy/repository/providers/sources";
import type { ProviderManifestDigest } from "@bernouy/ulvia-sources/execution";
import type { MongoClient } from "mongodb";
import { loadOfficialManifest } from "../../runtime/instances/system/artifacts";
import type { LoadedSystemArtifacts } from "../../runtime/instances/system/artifacts";
import type { OfficialBootstrapSources } from "../../runtime/instances/system/bootstrap";
import { ProviderExecutionSupport } from "../../runtime/instances/system/execution/validation/support";
import { MongoProviderInstanceRegistry } from "../../runtime/instances/MongoProviderInstanceRegistry";
import { systemMigrationInstances, systemMigrationPlan } from "./plan";

/** Called only by explicit offline maintenance; a crash requires the complete cold checkpoint. */
export async function applySystemMigration(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    bootstrap: OfficialBootstrapSources,
    endpoint: string,
    expected: string,
    exportReview: (value: unknown) => Promise<void>,
) {
    const before = await systemMigrationPlan(mongo, artifacts, bootstrap, endpoint);
    if (before.digest !== expected) {
        throw new Error("SYSTEM_MIGRATION_PLAN_CHANGED");
    }
    const support = new ProviderExecutionSupport();
    for await (const row of systemMigrationInstances(mongo, artifacts, bootstrap, endpoint)) {
        await exportReview({
            schema: "ulvia.system-migration-export/v1",
            instanceId: row.instance.id,
            source: row.source,
            target: row.target,
            previousGrants: row.selected.grants,
            retiredDenials: row.consumers.retiredDenials,
        });
        if (!bootstrap.providers.readSourceReleases) {
            throw new Error("SYSTEM_MIGRATION_SOURCES_MISSING");
        }
        for (const source of await bootstrap.providers.readSourceReleases()) {
            await row.stores.sourceReleases.publish(source);
        }
        if (row.sourceOnly) {
            // No authority, selection, observation or business identity changes during a format-only migration.
            await new MongoProviderInstanceRegistry(mongo.db()).update(row.instance.id, row.instance.revision, {
                systemPlan: row.target,
            });
            continue;
        }
        await publishContractSet(row.stores.releases, row.retirements);
        const targetStores = sourceExecutionStores(row.db);
        await importProviderManifest(
            await loadOfficialManifest(bootstrap.providers, row.target),
            [bootstrap.providers],
            targetStores.releases,
            targetStores.manifests,
        );
        const old = row.installed.installation;
        const report = {
            ...row.installed.observation!.report,
            buildVersion: support.buildVersion,
            manifest: { version: row.target.manifest.version, digest: row.target.manifest.digest },
            implementations: row.target.contracts.map((pin) => ({ ...pin, status: "ready" })),
        };
        const approved = await targetStores.installations.reapprove(
            { siteId: "default", installationId: old.id },
            row.installed.revision,
            {
                candidate: {
                    id: old.id,
                    siteId: old.siteId,
                    providerId: old.providerId,
                    accountId: old.accountId,
                    endpoint: old.endpoint,
                    manifestVersion: row.target.manifest.version,
                    manifestDigest: row.target.manifest.digest as ProviderManifestDigest,
                    providerTokenRef: old.providerTokenRef,
                    ...(old.gatewayTokenRef ? { gatewayTokenRef: old.gatewayTokenRef } : {}),
                    configuration: old.configuration,
                },
                report,
                preparedAt: new Date().toISOString(),
                approvedBy: "system:operator:http-system-v2",
            },
        );
        await targetStores.installations.recordObservation(
            { siteId: "default", installationId: old.id },
            approved.revision,
            report,
        );
        await targetStores.selections.replace(
            "default",
            row.preview.plan.selections,
            row.selected.revision,
            row.consumers.grants,
        );
        await new MongoProviderInstanceRegistry(mongo.db()).update(row.instance.id, row.instance.revision, {
            systemPlan: row.target,
        });
    }
    return before;
}

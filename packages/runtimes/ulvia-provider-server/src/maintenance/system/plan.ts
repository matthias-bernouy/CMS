import reviewed from "./reviewed.json";
import { prepareOfficialRetirements } from "@bernouy/ulvia-provider/build";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { createHash } from "node:crypto";
import type { MongoClient } from "mongodb";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { loadDocumentedContract } from "@bernouy/repository/providers/sources";
import { MongoSiteUpgradeStorage } from "@bernouy/repository/upgrades/mongo";
import type { LoadedSystemArtifacts } from "../../runtime/instances/system/artifacts";
import type { OfficialBootstrapSources } from "../../runtime/instances/system/bootstrap";
import { readInstalledExecution } from "../../runtime/instances/system/execution/installed";
import { ProviderExecutionSupport } from "../../runtime/instances/system/execution/validation/support";
import { systemUpgradePlan } from "../../runtime/instances/system/execution/upgradePlan";
import { MongoProviderInstanceRegistry } from "../../runtime/instances/MongoProviderInstanceRegistry";
import { instanceDatabaseName } from "../../runtime/stores/storageRoots";
import { migrationStores, sourceExecutionStores } from "../forms/stores";
import { previewSelection } from "../forms/preview";
import { migrationMetadataSupport, requiresSystemMigration, assertSystemMigrationSemantics } from "./policy";
import { inspectSystemConsumers } from "./consumers";

async function systemRetirements(bootstrap: OfficialBootstrapSources, artifacts: LoadedSystemArtifacts) {
    if (bootstrap.providers.readSourceReleases) {
        return prepareOfficialRetirements(
            await Promise.all(artifacts.sources.map(async (source) => (await sourceExecutionProjection(source)).api)),
        );
    }
    const entries = (await bootstrap.providers.list("contract")).filter(
        (entry) =>
            !artifacts.contracts.some(
                ({ release, digest }) =>
                    release.contractId === entry.id && release.version === entry.version && digest === entry.digest,
            ),
    );
    if (entries.length > 16) {
        throw new Error("SYSTEM_MIGRATION_RETIREMENT_BOUND");
    }
    return Promise.all(entries.map((entry) => loadDocumentedContract(bootstrap.providers, entry)));
}

export async function* systemMigrationInstances(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    bootstrap: OfficialBootstrapSources,
    endpoint: string,
) {
    const current = new ProviderExecutionSupport();
    const metadata = await migrationMetadataSupport(current);
    const retirements = await systemRetirements(bootstrap, artifacts);
    if (
        await mongo
            .db()
            .collection("ulvia_provider_instance_transitions")
            .findOne({ status: { $ne: "succeeded" } }, { projection: { _id: 1 } })
    ) {
        throw new Error("SYSTEM_MIGRATION_ACTIVE_TRANSITION");
    }
    for await (const instance of new MongoProviderInstanceRegistry(mongo.db()).scan()) {
        if (!["ready", "disabled"].includes(instance.status)) {
            throw new Error("SYSTEM_MIGRATION_INSTANCE_NOT_READY");
        }
        const db = mongo.db(instanceDatabaseName(instance.storageKey));
        if (await new MongoSiteUpgradeStorage(db).getActive("default")) {
            throw new Error("SYSTEM_MIGRATION_SITE_TRANSITION");
        }
        const stores = migrationStores(db);
        if (instance.systemPlan?.format === "ulvia-source/v1") {
            await readInstalledExecution(instance, sourceExecutionStores(db), current, endpoint);
            continue;
        }
        const execution = await readInstalledExecution(instance, stores, metadata, endpoint);
        if (!requiresSystemMigration(execution.plan, current)) {
            continue;
        }
        await assertSystemMigrationSemantics(execution.plan, stores, artifacts, retirements);
        const target = systemUpgradePlan(execution.plan, artifacts);
        const sourceOnly =
            execution.plan.manifest.digest === target.manifest.digest &&
            execution.plan.contracts.length === target.contracts.length &&
            execution.plan.contracts.every((pin) =>
                target.contracts.some(
                    (next) =>
                        next.contractId === pin.contractId &&
                        next.version === pin.version &&
                        next.digest === pin.digest,
                ),
            );
        const installed = (await stores.installations.list("default")).find(
            ({ installation }) =>
                installation.providerId === current.providerId && installation.accountId === instance.id,
        )!;
        const selected = await stores.selections.get("default");
        if (!selected) {
            throw new Error("SYSTEM_MIGRATION_SELECTIONS_MISSING");
        }
        if (selected.plan.selections.some(({ installationId }) => installationId !== installed.installation.id)) {
            throw new Error(
                "SYSTEM_SOURCE_MIGRATION_EXTERNAL_SELECTION:Install a reviewed Source release for external implementations before migrating",
            );
        }
        const preview = await previewSelection(
            stores,
            execution.plan,
            target,
            artifacts,
            selected,
            installed.installation,
            retirements,
        );
        const consumers = await inspectSystemConsumers(
            db,
            stores,
            selected,
            preview,
            execution.plan,
            installed.installation.id,
            retirements,
        );
        yield {
            instance,
            sourceOnly,
            sourceEpoch: execution.plan.manifest.digest === reviewed.at(-1)!.manifest.digest,
            db,
            stores,
            source: execution.plan,
            target,
            installed,
            selected,
            preview,
            consumers,
            retirements,
        };
    }
}

export async function systemMigrationPlan(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    bootstrap: OfficialBootstrapSources,
    endpoint: string,
) {
    const hash = createHash("sha256");
    const instanceIds: string[] = [];
    let sourceOnly = 0;
    let sourceEpoch = 0;
    for await (const row of systemMigrationInstances(mongo, artifacts, bootstrap, endpoint)) {
        hash.update(
            canonicalizeIJson(
                {
                    instance: row.instance,
                    source: row.source,
                    target: row.target,
                    installed: row.installed,
                    selected: row.selected,
                    consumers: row.consumers,
                },
                64,
            ),
        );
        instanceIds.push(row.instance.id);
        sourceOnly += Number(row.sourceOnly);
        sourceEpoch += Number(row.sourceEpoch);
    }
    return { digest: hash.digest("hex"), instances: instanceIds.length, sourceOnly, sourceEpoch, instanceIds };
}

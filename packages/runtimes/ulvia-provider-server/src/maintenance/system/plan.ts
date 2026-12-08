import { createHash } from "node:crypto";
import type { MongoClient } from "mongodb";
import { canonicalizeIJson } from "@bernouy/ulvia-contracts/protocol";
import { loadDocumentedContract } from "@bernouy/repository/providers/sources";
import { MongoSiteUpgradeStorage } from "@bernouy/repository/upgrades/mongo";
import type { LoadedSystemArtifacts } from "../../runtime/instances/system/artifacts";
import type { OfficialBootstrapSources } from "../../runtime/instances/system/bootstrap";
import { readInstalledExecution } from "../../runtime/instances/system/execution/installed";
import { ProviderExecutionSupport } from "../../runtime/instances/system/execution/support";
import { systemUpgradePlan } from "../../runtime/instances/system/execution/upgradePlan";
import { MongoProviderInstanceRegistry } from "../../runtime/instances/MongoProviderInstanceRegistry";
import { instanceDatabaseName } from "../../runtime/stores/storageRoots";
import { migrationStores } from "../forms/stores";
import { previewSelection } from "../forms/preview";
import { migrationMetadataSupport, requiresSystemMigration, assertSystemMigrationSemantics } from "./policy";
import { inspectSystemConsumers } from "./consumers";

async function systemRetirements(bootstrap: OfficialBootstrapSources, artifacts: LoadedSystemArtifacts) {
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
        const execution = await readInstalledExecution(instance, stores, metadata, endpoint);
        if (!requiresSystemMigration(execution.plan, current)) {
            continue;
        }
        await assertSystemMigrationSemantics(execution.plan, stores, artifacts, retirements);
        const target = systemUpgradePlan(execution.plan, artifacts);
        const installed = (await stores.installations.list("default")).find(
            ({ installation }) =>
                installation.providerId === current.providerId && installation.accountId === instance.id,
        )!;
        const selected = await stores.selections.get("default");
        if (!selected) {
            throw new Error("SYSTEM_MIGRATION_SELECTIONS_MISSING");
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
    }
    return { digest: hash.digest("hex"), instances: instanceIds.length, instanceIds };
}

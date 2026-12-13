import type { ProviderInstanceRecord } from "@bernouy/ulvia-provider";
import type { ProviderExecutionSupport } from "../../runtime/instances/system/execution/validation/support";
import { installedSourcePlan } from "../../runtime/instances/system/execution/sources/installed";
import { nativeSourceReaders } from "../../runtime/gateway/native/sources/stores";
import { readInstalledExecution } from "../../runtime/instances/system/execution/installed";
import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import type { ReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { MongoReleaseCatalogue } from "@bernouy/repository/contracts/mongo";
import {
    MongoProviderManifestCatalogue,
    MongoProviderInstallationStore,
    MongoContractSelectionStore,
} from "@bernouy/repository/providers/mongo";
import { CatalogueSelectionDependencies } from "@bernouy/repository/providers/selections";
import type { Db } from "mongodb";
export function migrationStores(db: Db) {
    return stores(db, new MongoReleaseCatalogue(db));
}
export function sourceExecutionStores(db: Db) {
    return stores(db, new SourceApiCatalogue(new MongoSourceCatalogue(db)));
}
function stores(db: Db, releases: ReleaseCatalogue) {
    const manifests = new MongoProviderManifestCatalogue(db, releases);
    const installations = new MongoProviderInstallationStore(db, manifests, () => new Date().toISOString());
    const dependencies = new CatalogueSelectionDependencies(releases, manifests, installations);
    return {
        sourceReleases: new MongoSourceCatalogue(db),
        releases,
        manifests,
        installations,
        dependencies,
        selections: new MongoContractSelectionStore(db, dependencies),
    };
}

/** Only the offline, metadata-only checkpoint between the two migration stages still needs a host snapshot. */
export async function nativeMaintenanceReaders(db: Db, instanceId: string) {
    const scope = { instanceId, siteId: "default" };
    const readers = nativeSourceReaders(db, scope, () => new Date().toISOString());
    if (await readers.selections.current(scope)) {
        return readers;
    }
    const projection = { _id: 1 };
    if (
        (await db.collection("cms_source_state_transitions").findOne({}, { projection })) ||
        (await db.collection("cms_source_installations").findOne({}, { projection }))
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_INCOMPLETE");
    }
    return null;
}

export async function reviewSourceMaintenance(
    db: Db,
    instance: ProviderInstanceRecord,
    support: ProviderExecutionSupport,
    endpoint: string,
) {
    const readers = await nativeMaintenanceReaders(db, instance.id);
    if (readers) {
        await installedSourcePlan(instance, readers, support, endpoint);
        return;
    }
    await readInstalledExecution(instance, sourceExecutionStores(db), support, endpoint);
}

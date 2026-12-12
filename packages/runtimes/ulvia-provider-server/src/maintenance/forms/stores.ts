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

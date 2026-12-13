import type { Db } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { MongoSourceInstallationStore, MongoSourceSelectionStore } from "@bernouy/repository/sources/runtime/mongo";
import { CatalogueSourceSelectionDependencies } from "@bernouy/repository/sources/runtime";
import { MongoIdentityService } from "@bernouy/cms-gateway/identity/mongo";
import { ProviderIdentityAliases } from "@bernouy/cms-gateway/identity";

export function nativeSourceReaders(db: Db, scope: SourceScope, clock: () => string) {
    const sources = new MongoSourceCatalogue(db);
    // This local execution catalogue owns admitted available descriptions, not remote registry withdrawal state.
    const catalogue = {
        get: sources.get.bind(sources),
        isSelectable: async (id: string, version: string) => Boolean(await sources.get(id, version)),
    };
    const installations = new MongoSourceInstallationStore(db, scope, catalogue, clock);
    const selections = new MongoSourceSelectionStore(
        db,
        scope,
        new CatalogueSourceSelectionDependencies(catalogue, installations),
        clock,
    );
    const assertTransitionComplete = async () => {
        const row = await db
            .collection<{ _id: string; completed: boolean }>("cms_source_state_transitions", {
                readPreference: "primary",
                readConcern: { level: "majority" },
            })
            .findOne(
                { _id: scope.instanceId + "\0" + scope.siteId },
                { projection: { _id: 0, completed: 1 }, maxTimeMS: 2000 },
            );
        if (row && row.completed !== true) {
            throw new Error("Unfinished native Source transition");
        }
    };
    return { sources, installations, selections, assertTransitionComplete };
}

export async function nativeSourceGatewayStores(db: Db, scope: SourceScope, clock: () => string) {
    const { sources, installations, selections, assertTransitionComplete } = nativeSourceReaders(db, scope, clock);
    const identities = new MongoIdentityService(db);
    await sources.init();
    await installations.init();
    await identities.init();
    // Keep the existing authority-wide alias namespace and immutable v1 identity keys.
    const aliases = new ProviderIdentityAliases(identities);
    return {
        sources,
        installations,
        selections,
        assertTransitionComplete,
        identities: {
            getOrCreate: (value: { authorityId: string }, subjectId: string) =>
                aliases.getOrCreate({ providerId: value.authorityId }, subjectId),
            resolve: (value: { authorityId: string }, alias: string) =>
                aliases.resolve({ providerId: value.authorityId }, alias),
        },
    };
}

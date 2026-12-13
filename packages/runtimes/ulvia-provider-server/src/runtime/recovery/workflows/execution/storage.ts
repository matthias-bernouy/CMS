import { MongoWorkflowStore, MongoWorkflowValues, MongoWorkflowInstallations } from "@bernouy/workflows/mongo";
import { withSiteWriteFence } from "@bernouy/repository/upgrades";
import type { ProviderStores } from "../../../stores/providerStores";

export async function workflowStorage(stores: ProviderStores, siteId: string) {
    const values = new MongoWorkflowValues(stores.db, stores.fieldCrypto);
    const store = new MongoWorkflowStore(stores.db, values);
    await store.open();
    const mutations = ["create", "replace", "markPublished", "finishPublication"];
    const installationStore = withSiteWriteFence(
        await new MongoWorkflowInstallations(stores.db).init(),
        stores.upgradeStorage,
        siteId,
        mutations,
        mutations,
    );
    return { store, values, installationStore };
}

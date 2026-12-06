import { CollectionStore, MemoryCollectionStorage } from "@bernouy/repository/collections/installations";
import { DefaultProviderCapabilityDispatcher } from "@bernouy/ulvia-provider";
import { installationsFeature } from "@bernouy/repository/features/installations";
import { mountInstallations } from "../../mount";

export const blocId = "ulvia--foundation--button";
export const dependency = {
    collectionId: "ulvia/foundation",
    publisherId: "ulvia",
    versionRange: "^1.0.0",
    imports: { blocs: [{ id: blocId }], themeTokens: [] },
};
export function release(name: string, exported = false, dependencies: unknown[] = []) {
    return {
        kind: "collection",
        protocol: "ulvia-collection/v1",
        schemaDialect: "ulvia-schema/v1",
        collectionId: `ulvia/${name}`,
        publisherId: "ulvia",
        version: "1.0.0",
        name: "label",
        locale: "en",
        translations: { en: { label: "Collection", description: "A collection" } },
        assets: [],
        blocs: [
            {
                kind: "component",
                catalogue: "hidden",
                root: { accepts: ["div"] },
                id: `ulvia--${name}--button`,
                label: "label",
                description: "description",
                categories: ["label"],
                markup: "<div></div>",
                uses: [],
                requires: [],
                slots: {},
            },
        ],
        exports: { blocs: exported ? [`ulvia--${name}--button`] : [], themeTokens: [] },
        dependencies,
    };
}
export async function refusalFixture(exported = false, importedBlocId = blocId) {
    const storage = new MemoryCollectionStorage();
    const store = new CollectionStore(storage);
    const foundationSource = release("foundation", exported);
    foundationSource.blocs[0]!.id = importedBlocId;
    foundationSource.exports.blocs = exported ? [importedBlocId] : [];
    const foundation = await store.importRelease(foundationSource);
    const consumer = await store.importRelease(
        release("consumer", false, [
            { ...dependency, imports: { ...dependency.imports, blocs: [{ id: importedBlocId }] } },
        ]),
    );
    await store.install("default", foundation.digest, 0);
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    await mountInstallations(dispatcher, { collections: store });
    const input = {
        expectedRevision: 1,
        targets: [
            {
                repositoryId: "official",
                publisherId: "ulvia",
                collectionId: "ulvia/consumer",
                version: "1.0.0",
                digest: consumer.digest,
                approvedBrowserRiskDigest: consumer.digest,
            },
        ],
    };
    const context = {
        requestId: crypto.randomUUID(),
        contractVersion: installationsFeature.version,
        siteId: "default",
        providerId: "ulvia/primary-provider",
    };
    const invoke = (capability: string, value = input) =>
        dispatcher.invoke("ulvia/cms.installations", capability, value, context);
    return { store, storage, dispatcher, context, input, invoke, foundation, consumer };
}

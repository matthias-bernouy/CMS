import { InMemorySourceCatalogue } from "@bernouy/repository/sources";
import { RepositoryAuthoring } from "@bernouy/repository/repository/authoring";
import { InMemoryReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";

/** Invalid local source feedback must not require a network or publication credential. */
export function localAuthoring(root: string, onCredential = () => {}) {
    const unavailable = async (): Promise<never> => {
        throw new Error("Unexpected external operation");
    };
    const status = async () => ({ configured: false, repositoryUrl: "http://127.0.0.1", repositoryId: null });
    return new RepositoryAuthoring(
        {
            root,
            contracts: new InMemoryReleaseCatalogue(),
            sources: new InMemorySourceCatalogue(),
            readAsset: unavailable,
        },
        {
            repositoryUrl: "http://127.0.0.1",
            repositorySourceId: "local",
            listNamespaces: async () => ({ items: [], nextCursor: null }),
            connectionStatus: status,
            configureConnection: unavailable,
            disconnectConnection: status,
            claim: unavailable,
            credential: async () => {
                onCredential();
                throw new Error("Unexpected credential request");
            },
        },
    );
}

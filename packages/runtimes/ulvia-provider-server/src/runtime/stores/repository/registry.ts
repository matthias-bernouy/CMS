import type { CollectionVerifier } from "@bernouy/repository/collections/sources";
import type { Embeddings, VectorStore } from "@bernouy/text-search";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { RepositoryCapabilityService, RepositoryCapabilityError } from "@bernouy/repository/repository/capabilities";
import { RepositoryNamespaces } from "@bernouy/repository/repository/namespaces";
import { MongoRepositoryNamespaces } from "@bernouy/repository/repository/namespaces/mongo";
import {
    FilesystemCollectionLifecycle,
    FilesystemRegistryReads,
    FilesystemRepositoryCatalogueIndex,
    FilesystemRepositoryPublicationRegistry,
    FilesystemRepositoryPublicationUploadStore,
    recoverRepositoryStorage,
    withRepositoryWriteLock,
    withRepositoryReadLock,
} from "@bernouy/repository/repository/filesystem";
import { FilesystemRepositorySourceStore } from "@bernouy/repository/repository/sources";
import { RepositorySearch } from "@bernouy/repository/repository/search";
import { FilesystemRepositorySearchSource } from "@bernouy/repository/repository/search/filesystem";
import { ProviderCapabilityDispatchError } from "@bernouy/ulvia-provider";
import { RecoverySupervisor } from "../../recovery/RecoverySupervisor";
import type { ProviderStores } from "../providerStores";

/** One explicitly enabled registry, isolated by the Provider instance's database and files. */
export async function createInstanceRepository(
    stores: Pick<ProviderStores, "db" | "users" | "logger" | "releases">,
    filesDirectory: string,
    instanceId: string,
    model: Embeddings,
    vectors: VectorStore,
    verifier?: CollectionVerifier,
    retentionDays = 30,
) {
    const root = join(filesDirectory, "repository");
    await recoverRepositoryStorage(root);
    const namespaceStore = new MongoRepositoryNamespaces(stores.db, {
        shared: (key, operation, signal) =>
            withRepositoryReadLock(
                join(root, ".ownership-locks", createHash("sha256").update(key).digest("hex")),
                operation,
                signal,
            ),
        exclusive: (key, operation) =>
            withRepositoryWriteLock(
                join(root, ".ownership-locks", createHash("sha256").update(key).digest("hex")),
                operation,
            ),
    });
    await namespaceStore.init();
    const namespaces = new RepositoryNamespaces(namespaceStore, {
        exists: async (accountId) => Boolean(await stores.users.getBySub(accountId)),
    });
    const index = new FilesystemRepositoryCatalogueIndex(root, verifier);
    await index.prepareRecipes();
    const reads = new FilesystemRegistryReads(root, index, verifier);
    const uploads = new FilesystemRepositoryPublicationUploadStore(root);
    try {
        await uploads.recover();
    } catch (error) {
        await uploads.close();
        throw error;
    }
    const search = new RepositorySearch(new FilesystemRepositorySearchSource(root, index), model, vectors);
    const lifecycle = new FilesystemCollectionLifecycle(root, () => index.invalidate(), retentionDays);
    const purge = new RecoverySupervisor(
        async () => {
            await lifecycle.purgeDue();
            return 0;
        },
        60_000,
        25,
        (error) => stores.logger.error("repository.collection.purge.failed", {}, error),
    );
    await purge.start(false);
    const service = new RepositoryCapabilityService({
        collectionLifecycle: lifecycle,
        repositoryId: instanceId,
        namespaces,
        uploads,
        search,
        sources: new FilesystemRepositorySourceStore(root),
        registry: new FilesystemRepositoryPublicationRegistry(root, index, verifier, stores.releases),
        catalogue: (input, signal) => reads.catalogue(input, signal),
        recipes: (input, signal) => reads.recipes(input, signal),
        release: (coordinate) => reads.release(coordinate),
        asset: (coordinate, assetId) => reads.asset(coordinate, assetId),
    });
    return {
        service,
        namespaces,
        close: async () => {
            const errors: unknown[] = [];
            for (const close of [
                () => purge.stop(),
                () => lifecycle.close(),
                () => search.close(),
                () => uploads.close(),
            ]) {
                try {
                    await close();
                } catch (error) {
                    errors.push(error);
                }
            }
            if (errors.length) {
                throw new AggregateError(errors, "Repository shutdown failed");
            }
        },
        async withUserDeletion(sub: string, deletion: () => Promise<void>) {
            try {
                await namespaces.withoutOwnedNamespaces(sub, deletion);
            } catch (error) {
                if (error instanceof RepositoryCapabilityError) {
                    throw new ProviderCapabilityDispatchError("PROTECTED_USER", 409);
                }
                throw error;
            }
        },
    };
}

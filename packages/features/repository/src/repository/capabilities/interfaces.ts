import type { CatalogueListInput, RecipeCatalogueInput } from "repository/application/registry/interfaces/inputs";
import type { CatalogueListOutput, RecipeCatalogueOutput } from "repository/application/registry/interfaces/outputs";
import type { RepositorySearch } from "../search/core/service";
import type { z } from "zod";
import type {
    collectionArchiveQuery,
    collectionArchiveMutation,
    collectionArchiveOutput,
} from "repository/application/registry/schemas/publications/collections/lifecycle";
import type { RepositorySourceStore } from "../sources/interfaces";
import type { RepositoryNamespaces } from "../namespaces/accounts/RepositoryNamespaces";
import type {
    RemoteCoordinate,
    RepositoryPublicationRegistry,
    RepositoryPublicationUploadStore,
} from "../publication/types";

export interface RepositoryCapabilityPorts {
    readonly collectionLifecycle?: {
        get(
            input: Omit<CollectionArchiveQuery, "namespaceRevision">,
        ): Promise<z.output<typeof collectionArchiveOutput>>;
        change(
            input: Omit<CollectionArchiveMutation, "namespaceRevision">,
            archive: boolean,
        ): Promise<z.output<typeof collectionArchiveOutput>>;
    };
    readonly repositoryId: string;
    readonly search?: RepositorySearch;
    readonly sources?: RepositorySourceStore;
    readonly namespaces: RepositoryNamespaces;
    readonly registry: RepositoryPublicationRegistry;
    readonly uploads: RepositoryPublicationUploadStore;
    readonly catalogue: (
        input: CatalogueListInput & { readonly latestPerResource?: boolean },
        signal?: AbortSignal,
    ) => Promise<CatalogueListOutput>;
    readonly recipes?: (input: RecipeCatalogueInput, signal?: AbortSignal) => Promise<RecipeCatalogueOutput>;
    readonly release: (coordinate: RemoteCoordinate) => Promise<{
        stream: ReadableStream<Uint8Array>;
        contentType: string;
        contentLength: number;
        digest: string;
    } | null>;
    readonly asset: (coordinate: RemoteCoordinate, assetId: string) => ReturnType<RepositoryCapabilityPorts["release"]>;
}

export type RepositoryBinaryInput = Readonly<{ stream: ReadableStream<Uint8Array>; contentLength?: number }>;
export type CollectionArchiveQuery = z.output<typeof collectionArchiveQuery>;
export type CollectionArchiveMutation = z.output<typeof collectionArchiveMutation> &
    Readonly<{ version?: string; reason?: string }>;

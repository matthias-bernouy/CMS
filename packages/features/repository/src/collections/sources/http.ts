import { readRecipePage } from "./recipes";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { RecipeCatalogueInput } from "./recipeSchema";
import { DEFAULT_COLLECTION_LIMITS } from "repository/collections/core/limits";
import { inlineCollectionVerifier } from "./verification";
import type { CollectionVerifier } from "./verification";
import { repositoryBaseUrl } from "repository/repository-http/baseUrl";
import { registryCataloguePage } from "repository/repository-http/catalogueValues";
import { readCataloguePages } from "repository/repository-http/cataloguePages";
import {
    getRepositoryBytes,
    MAX_REPOSITORY_RESPONSE_BYTES,
    type RepositoryFetch,
} from "repository/repository-http/getBytes";
import type {
    CollectionRepositoryEntry,
    CollectionRepositoryReference,
    CollectionRepositorySource,
    CollectionBundleReadOptions,
} from "./interfaces";
import {
    parseCollectionCataloguePage,
    validCollectionReference,
    validCollectionRepositoryId,
} from "repository/collections/sources/parseCatalogue";

const ASSET_FETCH_CONCURRENCY = 4;
const CATALOGUE_PAGE_SIZE = 16;

export type HttpCollectionRepositoryOptions = Readonly<{
    verifier?: CollectionVerifier;
    request?: RepositoryFetch;
    allowInsecureHttp?: boolean;
}>;

export class HttpCollectionRepository implements CollectionRepositorySource {
    readonly id: string;
    private readonly base: URL;

    constructor(id: string, baseUrl: string, options: HttpCollectionRepositoryOptions = {}) {
        if (!validCollectionRepositoryId(id)) {
            throw new TypeError("Invalid collection repository ID");
        }
        this.id = id;
        this.base = repositoryBaseUrl(baseUrl, "Collection", options);
        this.request = options.request;
        this.verifier = options.verifier ?? inlineCollectionVerifier;
    }

    private readonly request?: RepositoryFetch;
    private readonly verifier: CollectionVerifier;

    recipes(input: RecipeCatalogueInput, signal?: AbortSignal) {
        return readRecipePage(this.base, input, signal, this.request);
    }

    async page(input: Parameters<NonNullable<CollectionRepositorySource["page"]>>[0], signal?: AbortSignal) {
        if (
            !Number.isSafeInteger(input.limit) ||
            input.limit < 1 ||
            input.limit > 100 ||
            (input.mode === "history" && (!input.collectionId || !input.publisherId))
        ) {
            throw new TypeError("Invalid collection page");
        }
        const { mode, collectionId, ...filters } = input;
        const bytes = await getRepositoryBytes(
            this.base,
            mode === "latest" ? "v1/collections" : "v1/catalogue",
            "Collection",
            {
                request: this.request,
                signal,
                query: { ...filters, ...(mode === "history" ? { kind: "collection", id: collectionId } : {}) },
            },
        );
        const page = parseCollectionCataloguePage(
            registryCataloguePage(
                parseStrictJson(bytes, MAX_REPOSITORY_RESPONSE_BYTES, 64),
                "collection",
                "collectionId",
            ),
            this.id,
        );
        if (
            page.entries.length > input.limit ||
            page.entries.some(
                (entry) =>
                    (input.collectionId !== undefined && entry.collectionId !== input.collectionId) ||
                    (input.publisherId !== undefined && entry.publisherId !== input.publisherId) ||
                    (input.version !== undefined && entry.version !== input.version),
            )
        ) {
            throw new TypeError("Repository collection page exceeds its scope");
        }
        return page;
    }

    async list(signal?: AbortSignal): Promise<CollectionRepositoryEntry[]> {
        return readCataloguePages(
            async (cursor) => {
                const bytes = await getRepositoryBytes(this.base, "v1/catalogue", "Collection", {
                    request: this.request,
                    signal,
                    query: { kind: "collection", limit: CATALOGUE_PAGE_SIZE, ...(cursor ? { cursor } : {}) },
                });
                return parseCollectionCataloguePage(
                    registryCataloguePage(
                        parseStrictJson(bytes, MAX_REPOSITORY_RESPONSE_BYTES, 64),
                        "collection",
                        "collectionId",
                    ),
                    this.id,
                );
            },
            (entry) => `${entry.publisherId}\0${entry.collectionId}\0${entry.version}`,
            "collection",
        );
    }

    async getMetadata(reference: CollectionRepositoryReference, signal?: AbortSignal) {
        if (!validCollectionReference(reference)) {
            throw new TypeError("Invalid repository reference");
        }
        const bytes = await getRepositoryBytes(
            this.base,
            `v1/releases/collection/${encodeURIComponent(reference.publisherId)}/${encodeURIComponent(reference.collectionId)}/${encodeURIComponent(reference.version)}`,
            "Collection",
            { request: this.request, signal },
        );
        return parseStrictJson(bytes, MAX_REPOSITORY_RESPONSE_BYTES, 64);
    }

    async get(reference: CollectionRepositoryReference, options?: CollectionBundleReadOptions) {
        options?.signal?.throwIfAborted();
        if (!validCollectionReference(reference)) {
            throw new TypeError("Invalid repository reference");
        }
        const metadata = options?.metadata ?? (await this.getMetadata(reference, options?.signal));
        options?.signal?.throwIfAborted();
        const release = (
            await (options?.verifier ?? this.verifier).metadata(metadata, reference.digest, options?.signal)
        ).release;
        if (
            release.publisherId !== reference.publisherId ||
            release.collectionId !== reference.collectionId ||
            release.version !== reference.version
        ) {
            throw new TypeError("Collection release identity mismatch");
        }
        const maxAssetBytes = options?.maxAssetBytes ?? DEFAULT_COLLECTION_LIMITS.maxBundleBytes;
        if (
            !Number.isSafeInteger(maxAssetBytes) ||
            maxAssetBytes < 0 ||
            release.assets.reduce((sum, asset) => sum + asset.byteLength, 0) > maxAssetBytes
        ) {
            throw new TypeError("Collection asset download exceeds its aggregate byte limit");
        }
        const assets = new Array<{ id: string; bytes: Uint8Array }>(release.assets.length);
        let nextIndex = 0;
        const fetchAsset = async () => {
            while (nextIndex < release.assets.length) {
                options?.signal?.throwIfAborted();
                const index = nextIndex++;
                const asset = release.assets[index]!;
                const assetBytes = await getRepositoryBytes(
                    this.base,
                    `v1/assets/collection/${encodeURIComponent(reference.publisherId)}/${encodeURIComponent(reference.collectionId)}/${encodeURIComponent(reference.version)}/${encodeURIComponent(asset.id)}`,
                    "Collection asset",
                    {
                        maxBytes: Math.min(asset.byteLength, DEFAULT_COLLECTION_LIMITS.maxAssetBytes),
                        accept: asset.mediaType,
                        request: this.request,
                        signal: options?.signal,
                    },
                );
                assets[index] = { id: asset.id, bytes: assetBytes };
            }
        };
        await Promise.all(Array.from({ length: Math.min(ASSET_FETCH_CONCURRENCY, release.assets.length) }, fetchAsset));
        return { release, assets };
    }
}

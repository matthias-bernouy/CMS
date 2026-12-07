import { CollectionDiscovery } from "./discovery";
import type { CollectionRepositoryEntry, CollectionRepositorySource } from "@bernouy/repository/collections/sources";
import {
    collectionBrowserRisk,
    collectionBrowserRiskDigest,
    type AdmittedCollectionRelease,
} from "@bernouy/repository/collections";
import { ProviderCapabilityDispatchError } from "../../../dispatch/registry";
import type { CmsCollectionDependencies } from "../../../ports/index";
import { CollectionSourceCaches } from "./cache";
export { CollectionSourceCaches } from "./cache";
import { inlineCollectionVerifier } from "@bernouy/repository/collections/sources";
import type { CollectionVerifier } from "@bernouy/repository/collections/sources";
import { availableCollections } from "./availability";
import { parseReference, sameRelease } from "./references";

export class CollectionSources {
    readonly discovery: CollectionDiscovery;
    private readonly byId: ReadonlyMap<string, CollectionRepositorySource>;

    constructor(
        private readonly store: CmsCollectionDependencies["collections"],
        sources: readonly CollectionRepositorySource[],
        private readonly verifier: CollectionVerifier = inlineCollectionVerifier,
        private readonly caches = new CollectionSourceCaches(),
    ) {
        this.discovery = new CollectionDiscovery(
            store,
            new Map(sources.map((source) => [source.id, source])),
            verifier,
            caches,
        );
        this.byId = new Map(sources.map((source) => [source.id, source]));
        if (this.byId.size !== sources.length) {
            throw new TypeError("Collection repository source IDs must be unique");
        }
    }

    async catalogue(siteId: string, channel: "stable" | "beta" | "all" = "stable", signal?: AbortSignal) {
        return availableCollections(this.store, this.byId, this.verifier, this.caches, siteId, channel, signal);
    }

    async stage(value: unknown): Promise<readonly { digest: string; repositoryId: string }[]> {
        return Promise.all(
            (await this.prepare(value)).map(async ({ target, artifact }) => {
                await this.store.importAdmittedRelease(artifact);
                return target;
            }),
        );
    }

    async prepare(value: unknown, signal?: AbortSignal) {
        if (!Array.isArray(value) || value.length < 1 || value.length > 256) {
            throw new ProviderCapabilityDispatchError("INVALID_INPUT", 422);
        }
        const references = value.map(parseReference);
        const catalogues = new Map<string, ReturnType<CollectionRepositorySource["list"]>>();
        const results = new Array<{
            target: { digest: string; repositoryId: string };
            artifact: AdmittedCollectionRelease;
        }>(references.length);
        let next = 0;
        await Promise.all(
            Array.from({ length: Math.min(4, references.length) }, async () => {
                while (next < references.length) {
                    signal?.throwIfAborted();
                    const index = next++;
                    const reference = references[index]!;
                    const source = this.byId.get(reference.repositoryId);
                    if (!source) {
                        throw new ProviderCapabilityDispatchError("NOT_FOUND", 404);
                    }
                    const lookupKey = `${source.id}\0${reference.publisherId}\0${reference.collectionId}\0${reference.version}`;
                    let catalogue = catalogues.get(lookupKey);
                    if (!catalogue) {
                        catalogue = source.page
                            ? source
                                  .page(
                                      {
                                          mode: "history",
                                          channel: "all",
                                          limit: 1,
                                          publisherId: reference.publisherId,
                                          collectionId: reference.collectionId,
                                          version: reference.version,
                                      },
                                      signal,
                                  )
                                  .then((page) => page.entries)
                            : source.list();
                        catalogues.set(lookupKey, catalogue);
                    }
                    const listed = (await catalogue).find((entry) => sameRelease(entry, reference));
                    if (!listed) {
                        throw new ProviderCapabilityDispatchError("NOT_FOUND", 404);
                    }
                    const artifact = await this.caches.admitted.load(
                        releaseKey(source, listed),
                        async (sharedSignal) => {
                            const bundle = await source.get(listed, { signal: sharedSignal });
                            const admitted = await this.verifier.artifact(
                                bundle.release,
                                bundle.assets,
                                listed.digest,
                                sharedSignal,
                            );
                            assertSameRelease(admitted, listed);
                            return admitted;
                        },
                        signal,
                    );
                    await this.store.validateReleaseRequirements(artifact);
                    const risk = collectionBrowserRiskDigest(collectionBrowserRisk(artifact.release));
                    if (risk !== reference.approvedBrowserRiskDigest) {
                        throw new ProviderCapabilityDispatchError("BROWSER_CAPABILITIES_APPROVAL_REQUIRED", 409);
                    }
                    results[index] = { target: { digest: artifact.digest, repositoryId: source.id }, artifact };
                }
            }),
        );
        return results;
    }
}

function releaseKey(source: CollectionRepositorySource, listed: CollectionRepositoryEntry): string {
    return `${source.id}\0${listed.publisherId}\0${listed.collectionId}\0${listed.version}\0${listed.digest}`;
}

function assertSameRelease(
    artifact: { release: AdmittedCollectionRelease["release"]; digest: string },
    listed: CollectionRepositoryEntry,
): void {
    if (!sameRelease({ ...artifact.release, digest: artifact.digest }, listed)) {
        throw new ProviderCapabilityDispatchError("RELEASE_MISMATCH", 409);
    }
}

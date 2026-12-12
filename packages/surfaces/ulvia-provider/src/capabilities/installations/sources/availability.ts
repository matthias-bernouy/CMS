import { releaseChannel } from "@bernouy/ulvia-sources/language/compatibility";
import { CollectionValidationError } from "@bernouy/repository/collections";
import type { CollectionRepositorySource, CollectionVerifier } from "@bernouy/repository/collections/sources";
import type { CmsCollectionDependencies } from "../../../ports/index";
import { ProviderCapabilityDispatchError } from "../../../dispatch/registry";
import type { CollectionSourceCaches } from "./cache";
import { verifiedCatalogueEntry, releaseAction } from "./catalogue";
import { sameRelease } from "./references";

/** Retain the complete legacy result while bounding hydration and draining failed/cancelled work. */
export async function availableCollections(
    store: CmsCollectionDependencies["collections"],
    sources: ReadonlyMap<string, CollectionRepositorySource>,
    verifier: CollectionVerifier,
    caches: CollectionSourceCaches,
    siteId: string,
    channel: "stable" | "beta" | "all",
    signal?: AbortSignal,
) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const fail = (error: unknown): never => {
        controller.abort(error);
        throw error;
    };
    const [snapshots, catalogueLists] = await Promise.all([
        Promise.allSettled([store.listInstalled(siteId).catch(fail)]),
        Promise.allSettled([...sources.values()].map((source) => source.list(active).catch(fail))),
    ]);
    // Drain every started reader before releasing the request, including failed source lists.
    active.throwIfAborted();
    const snapshotResult = snapshots[0]!;
    if (snapshotResult.status === "rejected") {
        throw snapshotResult.reason;
    }
    const snapshot = snapshotResult.value;
    const lists = catalogueLists.map((result) => {
        if (result.status === "rejected") {
            throw result.reason;
        }
        return result.value;
    });
    const listed = lists.flat();
    if (listed.length > 1024) {
        throw new ProviderCapabilityDispatchError("CATALOGUE_TOO_LARGE", 422);
    }
    const selected = listed.filter((entry) => channel === "all" || releaseChannel(entry.version) === channel);
    const releases = new Array<ReturnType<typeof verifiedCatalogueEntry>>(selected.length);
    let next = 0;
    const results = await Promise.allSettled(
        Array.from({ length: Math.min(4, selected.length) }, async () => {
            try {
                while (next < selected.length) {
                    active.throwIfAborted();
                    const index = next++;
                    const entry = selected[index]!;
                    const source = sources.get(entry.repositoryId);
                    if (!source) {
                        throw new ProviderCapabilityDispatchError("RELEASE_MISMATCH", 409);
                    }
                    const key = `${source.id}\0${entry.publisherId}\0${entry.collectionId}\0${entry.version}\0${entry.digest}`;
                    releases[index] = await caches.metadata.load(
                        key,
                        async (sharedSignal) => {
                            const value = await source.getMetadata(entry, sharedSignal);
                            let artifact;
                            try {
                                artifact = await verifier.metadata(value, entry.digest, sharedSignal);
                            } catch (error) {
                                if (sharedSignal.aborted) {
                                    throw error;
                                }
                                throw new ProviderCapabilityDispatchError(
                                    error instanceof CollectionValidationError
                                        ? "RELEASE_MISMATCH"
                                        : "CORE_UNAVAILABLE",
                                    error instanceof CollectionValidationError ? 409 : 503,
                                );
                            }
                            if (!sameRelease({ ...artifact.release, digest: artifact.digest }, entry)) {
                                throw new ProviderCapabilityDispatchError("RELEASE_MISMATCH", 409);
                            }
                            return verifiedCatalogueEntry(source.id, artifact);
                        },
                        active,
                    );
                }
            } catch (error) {
                controller.abort(error);
                throw error;
            }
        }),
    );
    const failed = results.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") {
        throw failed.reason;
    }
    active.throwIfAborted();
    const installed = new Map(snapshot.items.map((item) => [item.collectionId, item]));
    return {
        revision: snapshot.revision,
        repositories: [...sources.keys()],
        releases: releases.map((release) => ({
            ...structuredClone(release),
            action: releaseAction(release, installed.get(release.collectionId)),
        })),
        installed: snapshot.items.map(({ collectionId, digest, repositoryId, publisherId, version, configurable }) => ({
            collectionId,
            publisherId,
            version,
            digest,
            configurable,
            ...(repositoryId ? { repositoryId } : {}),
        })),
    };
}

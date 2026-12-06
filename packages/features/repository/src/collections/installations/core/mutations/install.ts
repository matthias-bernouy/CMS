import { CollectionInstallationError } from "../resourceIsolation/errors";
import { assertCollectionResourceIsolation } from "../resourceIsolation";
import { assertCollectionSiteRevision, writeCollectionSiteState } from "../siteState";
import type {
    CollectionInstallRequest,
    CollectionStorage,
} from "repository/collections/installations/interfaces/store";

/** Install one exact dependency graph atomically; request order is irrelevant. */
export async function installCollections(
    storage: CollectionStorage,
    siteId: string,
    requests: readonly CollectionInstallRequest[],
    expectedRevision: number,
    validateResources: typeof assertCollectionResourceIsolation = assertCollectionResourceIsolation,
): Promise<void> {
    if (requests.length === 0) {
        throw new TypeError("At least one collection release is required");
    }
    if (requests.length > 256) {
        throw new TypeError("Collection install plan exceeds its resource limit");
    }
    const artifacts = await Promise.all(
        requests.map(async (request) => {
            const artifact = await storage.getReleaseMetadata(request.digest);
            if (!artifact) {
                throw Object.assign(new Error("Unknown collection release"), { status: 404 });
            }
            return { artifact, repositoryId: request.repositoryId };
        }),
    );
    const state = await storage.readSite(siteId);
    assertCollectionSiteRevision(state.revision, expectedRevision);
    const candidateIds = artifacts.map(({ artifact }) => artifact.release.collectionId);
    if (new Set(candidateIds).size !== candidateIds.length) {
        throw new CollectionInstallationError({ reason: "DUPLICATE_COLLECTION" });
    }
    if (candidateIds.some((id) => state.installations.some((item) => item.collectionId === id))) {
        throw new CollectionInstallationError({
            reason: "ALREADY_INSTALLED",
            collectionId: candidateIds.find((id) => state.installations.some((item) => item.collectionId === id))!,
        });
    }
    const installedReleases = await Promise.all(
        state.installations.map(async (installation) => {
            const installed = await storage.getReleaseMetadata(installation.digest);
            if (!installed || installed.release.collectionId !== installation.collectionId) {
                throw new Error("Installed collection artifact is missing or inconsistent");
            }
            return installed.release;
        }),
    );
    validateResources([...installedReleases, ...artifacts.map(({ artifact }) => artifact.release)]);
    await writeCollectionSiteState(storage, siteId, state.revision, expectedRevision, {
        revision: expectedRevision + 1,
        installations: [
            ...state.installations,
            ...artifacts.map(({ artifact, repositoryId }) => ({
                collectionId: artifact.release.collectionId,
                digest: artifact.digest,
                ...(repositoryId ? { repositoryId } : {}),
                configuration: structuredClone(artifact.release.configuration?.defaults ?? {}),
                textOverrides: {},
            })),
        ],
    });
}

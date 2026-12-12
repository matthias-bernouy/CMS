import type { CollectionStore } from "../../../installations/core/CollectionStore";
import type { AdmittedCollectionRelease } from "../../../interfaces/CollectionAdmission";
import { verifyStoredCollectionArtifact } from "../../../core/admission/collectionArtifact";
import { renderCollectionExamples } from "../../rendering/render";
import { renderCollectionPresentation } from "../../rendering/presentations";
import type { DocumentRequest } from "./request";
export class DocumentResponseError extends Error {
    constructor(readonly status: number) {
        super("Collection document unavailable");
    }
}
const MAX_BYTES = 32 * 1024 * 1024;
export async function loadDocument(
    store: CollectionStore,
    siteId: string,
    reference: DocumentRequest,
    revision: number,
) {
    const artifacts = new Map<string, AdmittedCollectionRelease>();
    let loadedBytes = 0;
    const load = async (id: string): Promise<void> => {
        if (artifacts.has(id)) {
            return;
        }
        if (artifacts.size >= 32) {
            throw new DocumentResponseError(413);
        }
        const installed = await store.readInstalled(siteId, id);
        if (!installed) {
            throw new DocumentResponseError(404);
        }
        if (installed.revision !== revision) {
            throw new DocumentResponseError(503);
        }
        const { release, digest } = installed.collection;
        loadedBytes += Buffer.byteLength(JSON.stringify(release));
        if (loadedBytes > MAX_BYTES) {
            throw new DocumentResponseError(413);
        }
        const assets = [];
        for (const asset of release.assets) {
            loadedBytes += asset.byteLength;
            if (loadedBytes > MAX_BYTES) {
                throw new DocumentResponseError(413);
            }
            const bytes = await store.getReleaseAsset(digest, asset.id);
            if (!bytes) {
                throw new DocumentResponseError(503);
            }
            assets.push({ id: asset.id, bytes });
        }
        artifacts.set(id, await verifyStoredCollectionArtifact(release, assets, digest));
        for (const dependency of release.dependencies ?? []) {
            await load(dependency.collectionId);
        }
    };
    await load(reference.collectionId);
    const artifact = artifacts.get(reference.collectionId)!;
    const dependencies = [...artifacts.values()].filter((item) => item !== artifact);
    const options = { locale: reference.locale, themeMode: reference.themeMode };
    if (reference.kind === "presentations") {
        const bloc = artifact.release.blocs.find(({ id }) => id === reference.id);
        if (!bloc?.presentation || bloc.catalogue === "hidden") {
            throw new DocumentResponseError(404);
        }
        return renderCollectionPresentation(artifact, reference.id, dependencies, options);
    }
    if (!artifact.release.examples?.some(({ id }) => id === reference.id)) {
        throw new DocumentResponseError(404);
    }
    try {
        return await renderCollectionExamples(artifact, dependencies, undefined, {
            ...options,
            exampleId: reference.id,
            settings: reference.settings,
        });
    } catch (error) {
        if (error instanceof TypeError && Object.keys(reference.settings).length) {
            throw new DocumentResponseError(422);
        }
        throw error;
    }
}

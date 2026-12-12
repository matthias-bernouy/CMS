import type { AdmittedCollectionRelease } from "../../interfaces/CollectionAdmission";
import type { CollectionRelease } from "../../interfaces/CollectionRelease";
import { renderDocuments } from "./render";
import type { CollectionExampleExport, CollectionExampleRenderOptions, CollectionExampleRuntimes } from "./render";

function presentationDocument(bloc: CollectionRelease["blocs"][number]) {
    return {
        id: bloc.id,
        label: bloc.label,
        description: bloc.description,
        document: bloc.presentation!,
        requires: [],
        previews: [{ id: "document", frame: { width: 1280, height: 800 } }],
    };
}

/** Render the explicitly requested presentation with the shared document pipeline. */
export async function renderCollectionPresentation(
    artifact: AdmittedCollectionRelease,
    blocId: string,
    dependencies: readonly AdmittedCollectionRelease[] = [],
    options: CollectionExampleRenderOptions = {},
    runtimes?: CollectionExampleRuntimes,
): Promise<CollectionExampleExport> {
    const bloc = artifact.release.blocs.find(({ id }) => id === blocId);
    if (!bloc?.presentation) {
        throw new TypeError("Collection Bloc presentation not found");
    }
    return renderDocuments(artifact, dependencies, runtimes, options, [presentationDocument(bloc)], "presentations/");
}

/** Bulk exports validate and hydrate the collection graph once for all listed presentations. */
export async function renderCollectionPresentations(
    artifact: AdmittedCollectionRelease,
    dependencies: readonly AdmittedCollectionRelease[] = [],
    runtimes?: CollectionExampleRuntimes,
    options: CollectionExampleRenderOptions = {},
): Promise<CollectionExampleExport> {
    const documents = artifact.release.blocs
        .filter((bloc) => bloc.catalogue !== "hidden" && bloc.presentation)
        .map(presentationDocument);
    return renderDocuments(artifact, dependencies, runtimes, options, documents, "presentations/");
}

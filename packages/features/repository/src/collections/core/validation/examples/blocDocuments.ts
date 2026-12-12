import { parseHTML } from "linkedom";
import { validateExpandedPageDocument, validatePageDocument } from "@bernouy/content/page-document";
import type { CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import { collectionDocumentDefinitions } from "../../parsing/documents/definitions";
import { collectionDocumentWithDefaults } from "./document";
import { invalid } from "../../errors";

/** Documents explain or instantiate a Bloc; neither changes its runtime dependency graph. */
export function validateCollectionBlocDocuments(release: CollectionRelease): void {
    if (release.protocol !== "ulvia-collection/v2") {
        return;
    }
    const contracts = release.blocs.map((bloc) => ({ ...bloc, markupHTML: bloc.markup }));
    const imported =
        release.dependencies?.flatMap((dependency) => dependency.imports.blocs.map(({ id }) => ({ id }))) ?? [];
    for (const bloc of release.blocs) {
        for (const [field, source] of [
            ["initialDocument", bloc.initialDocument],
            ["presentation", bloc.presentation],
        ] as const) {
            if (!source) {
                continue;
            }
            const path = `$.blocs[${bloc.id}].${field}`;
            try {
                const materialized = collectionDocumentWithDefaults(release, source);
                const document = validatePageDocument(materialized.html, contracts, { unresolvedBlocs: imported });
                validateExpandedPageDocument(document.html, collectionDocumentDefinitions(release.blocs));
                if (field === "initialDocument") {
                    const { document: dom } = parseHTML("<html><body></body></html>");
                    dom.body.innerHTML = source.html;
                    const roots = [...dom.body.childNodes].filter(
                        (node) => node.nodeType === 1 || node.textContent?.trim(),
                    );
                    if (roots.length !== 1 || dom.body.firstElementChild?.getAttribute("cms-bloc") !== bloc.id) {
                        invalid("initial document must contain exactly one root matching the Bloc", path);
                    }
                }
            } catch (error) {
                invalid(error instanceof Error ? error.message : "invalid Bloc document", path);
            }
        }
    }
}

export function collectionBlocDocuments(release: Pick<CollectionRelease, "blocs">) {
    return release.blocs.flatMap((bloc) =>
        [
            ["initialDocument", bloc.initialDocument],
            ["presentation", bloc.presentation],
        ].flatMap(([field, document]) =>
            typeof document === "object" && document ? [{ id: `${bloc.id}/${field}`, document }] : [],
        ),
    );
}

import { collectionBlocDocuments } from "../../../core/validation/examples/blocDocuments";
import { assertCollectionDependencies } from "./dependencies";
import { CollectionInstallationError } from "./errors";
import {
    collectionExampleDocument,
    collectionDocumentWithDefaults,
} from "repository/collections/core/validation/examples/document";
import type { CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import { collectionThemeTokenId } from "repository/collections/core/namespace";
import { DEFAULT_COLLECTION_LIMITS } from "repository/collections/core/limits";
import { validateMarkup } from "repository/collections/core/validation/markup/validateMarkup";
import { validateExpandedPageDocument, validatePageDocument } from "@bernouy/content/page-document";
import { collectionDocumentDefinitions } from "repository/collections/core/parsing/documents/definitions";

export function assertCollectionResourceIsolation(releases: readonly CollectionRelease[]): void {
    const blocTags = new Set<string>();
    const themeTokens = new Set<string>();
    for (const release of releases) {
        for (const bloc of release.blocs) {
            assertUnique(blocTags, bloc.id, "Bloc tag");
        }
        for (const token of release.theme?.categories.flatMap((category) =>
            category.entries.filter((entry) => entry.type !== "font-face"),
        ) ?? []) {
            assertUnique(themeTokens, collectionThemeTokenId(release.collectionId, token.id), "theme token");
        }
    }
    assertCollectionDependencies(releases);
    validateInstalledExampleDocuments(releases);
    validateMarkup(
        releases.flatMap((release) => release.blocs),
        DEFAULT_COLLECTION_LIMITS,
    );
}

function validateInstalledExampleDocuments(releases: readonly CollectionRelease[]): void {
    const blocs = releases.flatMap((release) => release.blocs);
    const definitions = collectionDocumentDefinitions(blocs);
    for (const release of releases) {
        for (const example of [...(release.examples ?? []), ...collectionBlocDocuments(release)]) {
            const path = `Collection example ${release.collectionId}.${example.id}`;
            try {
                const html = release.examples?.some((item) => item.id === example.id)
                    ? collectionExampleDocument(release, example.id, releases).html
                    : collectionDocumentWithDefaults(release, example.document, releases).html;
                const document = validatePageDocument(
                    html,
                    blocs.map((bloc) => ({ ...bloc, markupHTML: bloc.markup })),
                );
                validateExpandedPageDocument(document.html, definitions);
            } catch (error) {
                reject(`${path} is invalid: ${error instanceof Error ? error.message : "invalid example document"}`);
            }
        }
    }
}

function assertUnique(seen: Set<string>, value: string, kind: string): void {
    if (seen.has(value)) {
        throw new CollectionInstallationError(
            {
                reason: "RESOURCE_COLLISION",
                resourceKind: kind === "Bloc tag" ? "blocs" : "themeTokens",
                resourceId: value,
            },
            `${kind} already belongs to an installed collection: ${value}`,
        );
    }
    seen.add(value);
}

function reject(message: string): never {
    throw new CollectionInstallationError({ reason: "RESOURCE_INVALID" }, message);
}

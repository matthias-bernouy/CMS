import type { WorkflowManifest } from "@bernouy/workflows/manifest";
import type { CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import { resolveCollectionTranslation } from "repository/collections/core/texts/translationCatalogue";
import type { ResolvedSource } from "@bernouy/ulvia-sources";
import type { RepositorySearchRow, RepositoryResourceReference } from "../interfaces";

export function searchRow(
    reference: RepositoryResourceReference,
    name: string,
    description: string,
    categories: readonly string[],
    sourceIds: readonly string[],
    content = "",
    blocId?: string,
): RepositorySearchRow {
    return {
        reference,
        ...(blocId ? { blocId } : {}),
        name: name.slice(0, 512).toWellFormed(),
        description: description.slice(0, 1600).toWellFormed(),
        categories: categories.slice(0, 32).map((category) => category.slice(0, 200).toWellFormed()),
        sourceIds: [...new Set(sourceIds)].slice(0, 128),
        text: `${blocId ?? reference.id}\n${name}\n${name}\n${description}\n${categories.join(" ")}\n${sourceIds.join(" ")}\n${content}`
            .slice(0, 262144)
            .toWellFormed(),
    };
}
export function collectionRows(release: CollectionRelease, digest: string): RepositorySearchRow[] {
    const reference = {
        kind: "collection" as const,
        publisherId: release.publisherId,
        id: release.collectionId,
        version: release.version,
        digest,
    };
    const translated = (key: string) => resolveCollectionTranslation(release, key);
    const blocs = release.blocs.filter((bloc) => bloc.catalogue !== "hidden");
    return [
        searchRow(
            reference,
            translated(release.name),
            release.description ? translated(release.description) : "",
            [],
            release.blocs.flatMap((bloc) => bloc.requires.map((requirement) => requirement.contractId)),
            blocs.map((bloc) => translated(bloc.label)).join(" "),
        ),
        ...blocs.map((bloc) =>
            searchRow(
                reference,
                translated(bloc.label),
                translated(bloc.description),
                (bloc.category
                    ? [bloc.category, ...(bloc.subcategory ? [bloc.subcategory] : []), ...(bloc.tags ?? [])]
                    : bloc.categories!
                ).map(translated),
                bloc.requires.map((requirement) => requirement.contractId),
                "",
                bloc.id,
            ),
        ),
    ];
}
export function sourceRow(source: ResolvedSource): RepositorySearchRow {
    const { release, digest } = source;
    return searchRow(
        { kind: "source", publisherId: release.publisherId, id: release.sourceId, version: release.version, digest },
        release.name,
        release.description ?? "",
        release.catalogue?.categories ?? [],
        source.lineage.map(({ release }) => release.sourceId),
        source.capabilities.map(({ definition }) => `${definition.id} ${definition.description ?? ""}`).join("\n"),
    );
}

export function workflowRow(manifest: WorkflowManifest, digest: string): RepositorySearchRow {
    return searchRow(
        {
            kind: "workflow",
            publisherId: manifest.publisherId,
            id: manifest.workflowId,
            version: manifest.version,
            digest,
        },
        manifest.name,
        manifest.description ?? "",
        ["automation"],
        manifest.requirements.map(({ contractId }) => contractId),
        manifest.documentation ?? "",
    );
}

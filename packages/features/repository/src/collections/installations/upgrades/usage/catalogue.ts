import type { CollectionRelease } from "../../../interfaces/CollectionRelease";
import type { UsageReference } from "./interfaces";
import { documentReferenceReader } from "./scan";
import type { UsageCollector } from "./analysis/collector";

export function collectionUsageInventory(
    releases: readonly CollectionRelease[],
    collector?: UsageCollector,
): readonly UsageReference[] {
    const references: UsageReference[] = [];
    const add = (reference: UsageReference) => (collector ? collector.add(reference) : references.push(reference));
    const reader = documentReferenceReader(releases);
    const read = (html: string, location: string) => {
        collector?.document(html);
        for (const reference of reader(html, location, "catalogue")) {
            add(reference);
        }
    };
    const owners = new Map(
        releases.flatMap((release) => release.blocs.map((bloc) => [bloc.id, release.collectionId] as const)),
    );
    const ownerOf = (id: string) => owners.get(id);
    for (const release of releases) {
        for (const [field, kind] of [
            ["blocs", "bloc"],
            ["themeTokens", "theme-token"],
            ["texts", "text"],
            ["assets", "asset"],
            ["states", "state"],
        ] as const) {
            for (const id of release.exports?.[field] ?? []) {
                add({
                    type: "resource",
                    collectionId: release.collectionId,
                    kind,
                    id,
                    location: `collection:${release.collectionId}/exports/${field}/${id}`,
                    scope: "catalogue",
                });
            }
        }
        for (const category of release.theme?.categories ?? []) {
            for (const entry of category.entries) {
                const location = `collection:${release.collectionId}/theme/${entry.id}`;
                if (entry.type === "font-face") {
                    add({
                        type: "resource",
                        collectionId: release.collectionId,
                        kind: "asset",
                        id: entry.asset,
                        location,
                        scope: "catalogue",
                    });
                } else {
                    for (const value of Object.values(entry.defaults)) {
                        read(value, location);
                    }
                }
            }
        }

        for (const dependency of release.dependencies ?? []) {
            for (const [field, kind] of [
                ["blocs", "bloc"],
                ["themeTokens", "theme-token"],
                ["texts", "text"],
                ["assets", "asset"],
                ["states", "state"],
            ] as const) {
                for (const item of dependency.imports[field] ?? []) {
                    add({
                        type: "resource",
                        collectionId: dependency.collectionId,
                        kind,
                        id: item.id,
                        location: `collection:${release.collectionId}/imports/${field}/${item.id}`,
                        scope: "runtime",
                    });
                }
            }
        }
        for (const bloc of release.blocs) {
            const location = `collection:${release.collectionId}/bloc:${bloc.id}`;
            read(bloc.markup, `${location}/markup`);
            for (const requirement of bloc.requires) {
                add({
                    ...requirement,
                    type: "capability",
                    location: `${location}/requires`,
                    scope: "catalogue",
                });
            }
            for (const id of [
                ...bloc.uses,
                ...Object.values(bloc.slots).flatMap(
                    (slot) =>
                        slot.accepts?.flatMap((accept) => (accept.kind === "component" ? [accept.tag] : [])) ?? [],
                ),
            ]) {
                const owner =
                    ownerOf(id) ??
                    release.dependencies?.find((dependency) => dependency.imports.blocs.some((item) => item.id === id))
                        ?.collectionId;
                if (owner) {
                    add({
                        type: "resource",
                        collectionId: owner,
                        kind: "bloc",
                        id,
                        location: `${location}/contract`,
                        scope: "catalogue",
                    });
                }
            }
        }
        for (const example of release.examples ?? []) {
            for (const requirement of example.requires) {
                add({
                    ...requirement,
                    type: "capability",
                    scope: "catalogue",
                    location: `collection:${release.collectionId}/example:${example.id}/requires`,
                });
            }
            read(example.document.html, `collection:${release.collectionId}/example:${example.id}`);
        }
    }
    return references;
}

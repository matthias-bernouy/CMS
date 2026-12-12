import { resourceRuntimeNamespace } from "@bernouy/ulvia-sources/language/protocol";
import type { CollectionRelease } from "../../../../interfaces/CollectionRelease";
import type { UsageSnapshot } from "../snapshot";
import { documentReferenceReader } from "../scan";
import type { UsageCollector } from "./collector";

export function collectSiteValues(
    snapshot: UsageSnapshot,
    releases: readonly CollectionRelease[],
    collector: UsageCollector,
) {
    const read = documentReferenceReader(releases);
    const collect = (value: unknown, location: string): void => {
        if (typeof value === "string") {
            collector.document(value);
            for (const reference of read(value, location, "runtime")) {
                collector.add(reference);
            }
        } else if (value && typeof value === "object") {
            for (const [key, child] of Object.entries(value)) {
                collect(child, `${location}/${key}`);
            }
        }
    };
    const system = structuredClone(snapshot.system);
    system.theme.sources = system.theme.sources.filter((source) => source.owner?.kind !== "contribution");
    const namespaces = [...releases]
        .sort((a, b) => b.collectionId.length - a.collectionId.length)
        .map(({ collectionId }) => ({ collectionId, prefix: `${resourceRuntimeNamespace(collectionId)}--` }));
    for (const theme of system.theme.themes) {
        for (const [mode, values] of Object.entries(theme.values)) {
            for (const key of Object.keys(values)) {
                const owner = namespaces.find(({ prefix }) => key.startsWith(prefix));
                if (owner) {
                    collector.add({
                        type: "resource",
                        kind: "theme-token",
                        collectionId: owner.collectionId,
                        id: key.slice(owner.prefix.length),
                        location: `site/system/theme/${theme.id}/${mode}/${key}`,
                        scope: "runtime",
                    });
                }
            }
        }
    }
    collect(system, "site/system");
    for (const installation of snapshot.installed.collections) {
        collect(installation.configuration, `collection:${installation.collectionId}/configuration`);
        for (const id of Object.keys(installation.textOverrides)) {
            collector.add({
                type: "resource",
                kind: "text",
                collectionId: installation.collectionId,
                id,
                scope: "runtime",
                location: `collection:${installation.collectionId}/text-overrides/${id}`,
            });
        }
    }
}

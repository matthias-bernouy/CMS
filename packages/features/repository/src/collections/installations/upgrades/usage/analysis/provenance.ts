import type { UsageConsumer, UsageReference } from "../interfaces";
import type { UsageSnapshot } from "../snapshot";

/** Enrich from the same fenced snapshot; no per-reference persistence reads. */
export function usageProvenance(
    snapshot: UsageSnapshot,
): (reference: UsageReference, context: string) => UsageReference {
    const pages = new Map(
        snapshot.pages.map((page) => [`page:${page.id}:${page.path}/${page.visible ? "published" : "draft"}`, page]),
    );
    const blocs = new Map(snapshot.records.map((record) => [record.tag, record]));
    const collections = new Map(
        snapshot.installed.collections.map((collection) => [collection.collectionId, collection]),
    );
    return (reference, context) => {
        let consumer: UsageConsumer | undefined;
        const page = pages.get(context);
        if (page) {
            consumer = {
                kind: "page",
                id: page.id,
                path: page.path,
                revision: page.revision,
                state: page.visible ? "published" : "draft",
            };
        }
        const blocId = /^local-bloc:([^/]+)/.exec(reference.location)?.[1];
        const record = blocId ? blocs.get(blocId) : undefined;
        if (record) {
            const definition = record.siteDefinition;
            consumer = {
                kind: "bloc",
                id: record.tag,
                state: reference.location.startsWith(`local-bloc:${record.tag}/draft/`)
                    ? "draft"
                    : reference.location.startsWith(`local-bloc:${record.tag}/published/`)
                      ? "published"
                      : "artifact",
                ...(definition
                    ? {
                          definitionId: definition.id,
                          draftRevision: definition.draftRevision,
                          publishedRevision: definition.publishedRevision,
                      }
                    : {}),
            };
        }
        const collectionId = /^collection:([^/]+\/[^/]+)(?:\/|$)/.exec(reference.location)?.[1];
        const collection = collectionId ? collections.get(collectionId) : undefined;
        if (collection) {
            consumer = {
                kind: "collection",
                id: collection.collectionId,
                version: collection.release.version,
                digest: collection.digest,
                state: "catalogue",
            };
        }
        return consumer ? { ...reference, consumer } : reference;
    };
}

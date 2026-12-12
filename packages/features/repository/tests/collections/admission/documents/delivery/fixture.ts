import { currentCollection } from "../fixture";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import { createInstalledCollectionDocumentHandler } from "repository/collections/delivery/http/documents";
import { collectionDocumentPath } from "repository/collections/delivery/rendering/paths";

export async function setup(transform = (source: ReturnType<typeof currentCollection>) => source) {
    const source = transform(currentCollection());
    const example = source.examples[0];
    example.document.html = example.document.html.replace("<div ", '<div id="demo-panel" ');
    example.controls = [{ target: "demo-panel", setting: "tone" }];
    source.blocs[0].settings[0] = {
        id: "tone",
        label: "example.label",
        type: "string",
        default: "neutral",
        control: {
            kind: "select",
            options: [
                { value: "neutral", label: "category.layout" },
                { value: "accent", label: "category.content" },
            ],
        },
    };
    const store = new CollectionStore(new MemoryCollectionStorage());
    const artifact = await store.importRelease(source);
    await store.install("site", artifact.digest, 0);
    const handler = createInstalledCollectionDocumentHandler(store, "site");
    const path = (kind: "examples" | "presentations", id: string, preview = "document", locale = "en-US") =>
        collectionDocumentPath(source.collectionId, locale, "light", kind, id, preview);
    return { source, store, artifact, handler, path, example };
}
export function request(path: string) {
    return new Request(`https://site.test${path}`);
}

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { currentCollection } from "../fixture";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import { createInstalledCollectionDocumentHandler } from "repository/collections/delivery/http/documents";
import { collectionDocumentPath } from "repository/collections/delivery/rendering/paths";

test.each(["examples", "presentations"] as const)(
    "installed %s serve assets referenced by their relative stylesheet URLs",
    async (kind) => {
        const source = currentCollection();
        const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
        source.assets = [
            {
                id: "mark.svg",
                mediaType: "image/svg+xml",
                byteLength: bytes.byteLength,
                digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
            },
        ];
        source.blocs[0].style = ':scope { background-image: url("{{ cms.asset.atlas.official/atlas.mark.svg }}"); }';
        const store = new CollectionStore(new MemoryCollectionStorage());
        const artifact = await store.importRelease(source, [{ id: "mark.svg", bytes }]);
        await store.install("site", artifact.digest, 0);
        const handler = createInstalledCollectionDocumentHandler(store, "site");
        const path = collectionDocumentPath(
            source.collectionId,
            "en-US",
            "light",
            kind,
            kind === "presentations" ? source.blocs[0].id : source.examples[0].id,
            kind === "presentations" ? "document" : "desktop",
        );
        const htmlUrl = new URL(path, "https://site.test");
        const response = await handler(new Request(htmlUrl));
        expect(response.status).toBe(200);
        const html = await response.text();
        const cssUrl = new URL(/href="([^"]+\.css)"/.exec(html)![1]!, htmlUrl);
        const stylesheet = await handler(new Request(cssUrl));
        expect(stylesheet.status).toBe(200);
        const css = await stylesheet.text();
        const assetUrl = new URL(/url\("([^"]+)"\)/.exec(css)![1]!, cssUrl);
        const asset = await handler(new Request(assetUrl));
        expect(asset.status).toBe(200);
        expect(asset.headers.get("content-type")).toBe("image/svg+xml");
        expect(new Uint8Array(await asset.arrayBuffer())).toEqual(bytes);
    },
);

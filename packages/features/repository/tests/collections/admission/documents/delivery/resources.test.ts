import { parseDocumentRequest } from "repository/collections/delivery/http/documents/request";
import { ContentDelivery } from "@bernouy/content/public-delivery";
import { expect, test } from "bun:test";
import { setup, request } from "./fixture";
import { createInstalledCollectionDocumentHandler } from "repository/collections/delivery/http/documents";

test("an installed presentation renders without editorial Pages and serves its relative assets", async () => {
    const { source, handler, path } = await setup();
    const url = path("presentations", source.blocs[0].id);
    const response = await handler(request(url));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toStartWith("text/html");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    const html = await response.text();
    expect(html).toContain("Another variant");
    const css = /href="([^"]+\.css)"/.exec(html)![1]!;
    const asset = await handler(new Request(new URL(css, `https://site.test${url}`)));
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toStartWith("text/css");
    const head = await handler(new Request(`https://site.test${url}`, { method: "HEAD" }));
    expect(await head.text()).toBe("");
});

test("only declared settings alter a demonstration and the stored release stays unchanged", async () => {
    const { source, store, artifact, handler, path, example } = await setup();
    const url = path("examples", example.id, "desktop");
    const render = (settings: unknown) =>
        handler(request(`${url}?settings=${encodeURIComponent(JSON.stringify(settings))}`));
    const valid = await render({ "demo-panel/tone": "neutral" });
    expect(valid.status).toBe(200);
    expect(await valid.text()).toContain('tone="neutral"');
    expect((await handler(request(url))).status).toBe(200);
    for (const settings of [
        { "demo-panel/tone": "invalid" },
        { "demo-panel/tone": true },
        { "demo-panel/unknown": "x" },
        { "other/tone": "neutral" },
    ]) {
        expect((await render(settings)).status).toBe(422);
    }
    const installed = await store.readInstalled("site", source.collectionId);
    expect(installed!.collection.digest).toBe(artifact.digest);
    expect(installed!.collection.release.examples![0]!.document.html).toContain('tone="accent"');
});

test("document resources cannot cross instance, target or path boundaries", async () => {
    const { source, store, handler, path } = await setup();
    const foreign = createInstalledCollectionDocumentHandler(store, "other");
    const url = path("presentations", source.blocs[0].id);
    expect((await foreign(request(url))).status).toBe(404);
    expect((await handler(request(path("examples", "missing", "desktop")))).status).toBe(404);
    expect((await handler(request(url.replace(/[^/]+$/, "%2e%2e%2fsecret")))).status).toBe(404);
    expect((await handler(request(`${url}?settings=%7B%7D&unknown=1`))).status).toBe(404);
});

test("ordinary public Content delivery preserves encoded collection identities and demo queries without Page reads", async () => {
    const { source, handler, path, example } = await setup();
    const unused = () => {
        throw new Error("Document delivery must not read editorial Pages");
    };
    const delivery = new ContentDelivery({
        publicUrl: "https://site.test",
        content: new Proxy({}, { get: unused }) as never,
        cache: {} as never,
        logger: {} as never,
        resolveContributedAssets: async (value) => value,
        serveCollectionAsset: async () => unused(),
        serveCollectionDocument: handler,
    });
    const url = path("presentations", source.blocs[0].id);
    expect(url).toContain("%2F");
    const response = await delivery.resolvePath({ path: url, method: "GET", query: [] }, { kind: "anonymous" });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Another variant");
    const changed = await delivery.resolvePath(
        {
            path: path("examples", example.id, "desktop"),
            method: "GET",
            query: [{ name: "settings", value: JSON.stringify({ "demo-panel/tone": "neutral" }) }],
        },
        { kind: "anonymous" },
    );
    expect(changed.status).toBe(200);
    expect(await changed.text()).toContain('tone="neutral"');
});

test("document resource paths retain admitted asset filenames while refusing encoded traversal", async () => {
    const { path, example } = await setup();
    const url = path("examples", example.id, "desktop");
    const asset = url.replace(/[^/]+$/, "assets/atlas.official/atlas/notes..txt");
    expect(parseDocumentRequest(request(asset))!.path).toBe("assets/atlas.official/atlas/notes..txt");
    expect(parseDocumentRequest(request(url.replace(/[^/]+$/, "%2e%2e%2fprivate")))).toBeNull();
});

import { expect, test } from "bun:test";
import { gunzipSync } from "bun";
import { InMemoryContentRepository, ValidatingContentRepository, createContentReader } from "@bernouy/content";
import { MemoryBlobStore } from "@bernouy/blob-store/memory";
import { updateCmsPageIndexing } from "content/pages/core/contracts/indexing";
import { mountPublicPages } from "../delivery/routing/publicPage.fixture";
import { sitemapRuntime } from "../../seo/sitemap/fixture";

test("indexing changes preserve public accessibility and propagate to HTML, static sitemap and refreshed snapshots", async () => {
    const repository = new ValidatingContentRepository(new InMemoryContentRepository());
    await repository.updateSystem({ site: { visible: true, host: "https://example.test", language: "en" } });
    await repository.insertPage("/public", "Public", "");
    const page = (await repository.getPage("/public"))!;
    await repository.updatePage({ id: page.id, visible: true }, 1);
    const mounted = mountPublicPages({ repository });
    const store = new MemoryBlobStore();
    const snapshots = sitemapRuntime({ store, content: createContentReader(repository) });
    await snapshots.service.materialize();
    const xml = async () => {
        const response = await snapshots.sitemap(new Request("https://example.test/sitemap.xml"));
        const index = await response.text();
        const url = index.match(/<loc>([^<]+\.xml\.gz)<\/loc>/u)?.[1];
        if (!url) {
            return index;
        }
        const chunk = await snapshots.chunk(new Request(url));
        return new TextDecoder().decode(gunzipSync(await chunk.arrayBuffer()));
    };
    expect(await xml()).toContain("https://example.test/public");
    const disabled = await updateCmsPageIndexing(repository, { id: page.id, expectedRevision: 2, enabled: false });
    const response = await mounted.get(new Request("https://example.test/public"));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('content="noindex,follow"');
    expect(await (await mounted.get(new Request("https://example.test/sitemap.xml"))).text()).not.toContain(
        "https://example.test/public",
    );
    await snapshots.service.materialize();
    expect(await xml()).not.toContain("https://example.test/public");
    await updateCmsPageIndexing(repository, { id: page.id, expectedRevision: disabled.revision, enabled: true });
    expect(await (await mounted.get(new Request("https://example.test/public"))).text()).not.toContain(
        'content="noindex,follow"',
    );
    await snapshots.service.materialize();
    expect(await xml()).toContain("https://example.test/public");
});

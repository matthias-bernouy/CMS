import { expect, test } from "bun:test";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { InMemoryReleaseCatalogue } from "repository/contracts/default-implementation/memory/InMemoryReleaseCatalogue";
import { preparationSources } from "repository/repository/authoring/resources/dependencies/sources";
import { preparationCatalogue } from "repository/repository/authoring/resources/dependencies/catalogue";
import type { CollectionPublisher } from "repository/repository/authoring/CollectionAuthoring";
import { sourceGraphFixture } from "../../../../../platform/sources/tests/graphFixture";

async function fixture() {
    const graph = await sourceGraphFixture();
    const calls: string[] = [];
    let rows = [
        {
            kind: "source",
            publisherId: "example",
            id: graph.leaf.release.sourceId,
            version: graph.leaf.release.version,
            digest: graph.leaf.digest,
            metadata: { name: "Notes" },
        },
    ];
    const publisher = {
        repositoryUrl: "https://repository.example.com",
        repositorySourceId: "official",
        connectionStatus: async () => ({ configured: true }),
        request: async (url: URL, init: RequestInit) => {
            calls.push(url.pathname);
            expect(init.redirect).toBe("error");
            expect(new Headers(init.headers).has("authorization")).toBe(false);
            if (url.pathname.endsWith("/v1/catalogue")) {
                expect(JSON.parse(init.body as string).kind).toBe("source");
                return Response.json({ releases: rows });
            }
            const source = graph.sources.find(({ release }) =>
                url.pathname.endsWith(
                    `/source/${release.publisherId}/${encodeURIComponent(release.sourceId)}/${release.version}`,
                ),
            );
            return source ? new Response(source.canonicalJson) : new Response(null, { status: 404 });
        },
    } as CollectionPublisher;
    return {
        ...graph,
        calls,
        publisher,
        setRows: (next: typeof rows) => {
            rows = next;
        },
    };
}

test("preparation verifies a complete Source lineage once without assets or catalogue mutations", async () => {
    const f = await fixture();
    const remote = preparationSources(f.publisher);
    const [left, right] = await Promise.all([
        remote.get(f.leaf.release.sourceId, "1.0.0"),
        remote.get(f.leaf.release.sourceId, "1.0.0"),
    ]);
    expect(left).toBe(right);
    expect(left?.digest).toBe(f.leaf.digest);
    expect(f.calls.length).toBe(4);
    expect(f.calls.some((path) => /assets|contract|provider-manifest/u.test(path))).toBe(false);
    const base = new InMemoryReleaseCatalogue();
    const catalogue = preparationCatalogue(base, f.publisher);
    const record = await catalogue.get(f.leaf.release.sourceId, "1.0.0");
    expect(record?.admission.digest).toBe((await sourceExecutionProjection(f.leaf)).api.digest);
    expect(await catalogue.findByDigest(record!.admission.digest)).toBe(record);
    await expect(catalogue.publish(record!.admission)).rejects.toThrow("read-only");
    const before = f.calls.length;
    for (const ancestor of f.sources.slice(0, -1)) {
        expect((await catalogue.get(ancestor.release.sourceId, ancestor.release.version))?.admission.digest).toBe(
            (await sourceExecutionProjection(ancestor)).api.digest,
        );
    }
    expect(f.calls.length).toBe(before);
    expect(await base.list()).toEqual([]);
});

test("preparation rejects legacy kinds, wrong coordinates and duplicate Source catalogue entries before downloads", async () => {
    for (const change of [{ kind: "contract" }, { id: "other/notes", publisherId: "other" }, { version: "2.0.0" }]) {
        const f = await fixture();
        f.setRows([
            {
                kind: "source",
                publisherId: "example",
                id: f.leaf.release.sourceId,
                version: "1.0.0",
                digest: f.leaf.digest,
                metadata: { name: "Notes" },
                ...change,
            },
        ]);
        await expect(preparationSources(f.publisher).get(f.leaf.release.sourceId, "1.0.0")).rejects.toThrow();
        expect(f.calls.length).toBe(1);
    }
    const f = await fixture();
    const row = {
        kind: "source",
        publisherId: "example",
        id: f.leaf.release.sourceId,
        version: "1.0.0",
        digest: f.leaf.digest,
        metadata: { name: "Notes" },
    };
    f.setRows([row, row]);
    await expect(preparationSources(f.publisher).get(row.id, row.version)).rejects.toThrow();
    expect(f.calls.length).toBe(1);
});

test("preparation refuses Source digest corruption and malformed coordinates", async () => {
    const f = await fixture();
    f.setRows([
        {
            kind: "source",
            publisherId: "example",
            id: f.leaf.release.sourceId,
            version: "1.0.0",
            digest: `sha256:${"0".repeat(64)}`,
            metadata: { name: "Notes" },
        },
    ]);
    const reader = preparationSources(f.publisher);
    await expect(reader.get(f.leaf.release.sourceId, "1.0.0")).rejects.toThrow("digest");
    const before = f.calls.length;
    await expect(reader.get("../foreign", "1.0.0")).rejects.toThrow("coordinate");
    await expect(reader.get("example/leaf", "01.0.0")).rejects.toThrow("coordinate");
    expect(f.calls.length).toBe(before);
});

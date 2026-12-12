import { expect, test, spyOn } from "bun:test";
import { SourceMetadataCache } from "@bernouy/cms-gateway/source";
import { admitSourceRelease, assertAdmittedSource, sourceMetadata } from "@bernouy/ulvia-sources";
import { sourceGraphFixture } from "../../../../sources/tests/graphFixture";
import { sourceFixture, emptyReader } from "../../../../sources/tests/fixture";

const reference = (source: Awaited<ReturnType<typeof admitSourceRelease>>) => ({
    sourceId: source.release.sourceId,
    version: source.release.version,
    digest: source.digest,
});

test("native route metadata resolves exact ancestry once with no API/Provider admission or asset retention", async () => {
    const graph = await sourceGraphFixture();
    const reads: string[] = [];
    const cache = new SourceMetadataCache({
        get: async (id, version) => {
            reads.push(id);
            return graph.reader.get(id, version);
        },
    });
    const hashes = spyOn(crypto.subtle, "digest");
    try {
        const first = await cache.get(reference(graph.leaf));
        expect(first.resolved.lineage.map(({ release }) => release.sourceId)).toEqual([
            "example/leaf",
            "example/middle",
            "example/base",
        ]);
        expect(first.resolved.capabilities[0]!.owner.sourceId).toBe("example/base");
        expect(await cache.get(reference(graph.leaf))).toBe(first);
        expect(reads).toEqual(["example/leaf", "example/middle", "example/base"]);
        expect(first.bytes).toBe(
            graph.sources.reduce((sum, source) => sum + new TextEncoder().encode(source.canonicalJson).byteLength, 0),
        );
        expect(hashes).toHaveBeenCalledTimes(0);
    } finally {
        hashes.mockRestore();
    }
});

test("verified metadata views retain native pins but release documentation blobs", async () => {
    const bytes = new TextEncoder().encode("# Public documentation\n");
    const digest = `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
    const source = await admitSourceRelease(
        {
            ...(await sourceFixture()),
            documentation: [
                { path: "overview.md", title: "Public documentation", byteLength: bytes.byteLength, digest },
            ],
        },
        emptyReader,
        [{ id: "docs/overview.md", bytes }],
    );
    expect(source.documentationAssets).toHaveLength(1);
    const metadata = sourceMetadata(source);
    assertAdmittedSource(metadata);
    expect(metadata).not.toBe(source);
    expect(metadata.digest).toBe(source.digest);
    expect(metadata.canonicalJson).toBe(source.canonicalJson);
    expect(metadata.documentationAssets).toBeUndefined();
    const cached = await new SourceMetadataCache({ get: async () => source }).get(reference(source));
    expect(cached.source.documentationAssets).toBeUndefined();
    expect(cached.source.fixtureAssets).toBeUndefined();
    expect(() => sourceMetadata({ ...source })).toThrow("verified admission");
});

test("cache keys bind complete coordinates and failed immutable loads can retry", async () => {
    const source = await admitSourceRelease(await sourceFixture(), emptyReader);
    let missing = true;
    let reads = 0;
    const cache = new SourceMetadataCache({
        get: async () => {
            reads++;
            return missing ? null : source;
        },
    });
    await expect(cache.get(reference(source))).rejects.toThrow("unavailable");
    missing = false;
    expect((await cache.get(reference(source))).source.digest).toBe(source.digest);
    expect(reads).toBe(2);
    await expect(cache.get({ ...reference(source), sourceId: "example/other" })).rejects.toThrow("coordinate mismatch");
    await expect(cache.get({ ...reference(source), digest: `sha256:${"b".repeat(64)}` })).rejects.toThrow(
        "unavailable",
    );
    await expect(cache.get({ ...reference(source), contractId: source.release.sourceId } as never)).rejects.toThrow();
});

import { expect, test } from "bun:test";
import { CollectionSources } from "@bernouy/ulvia-provider";
import {
    admitCollectionRelease,
    collectionBrowserRisk,
    collectionBrowserRiskDigest,
} from "@bernouy/repository/collections";
import type { CollectionRepositorySource } from "@bernouy/repository/collections/sources";
import { CollectionStore, MemoryCollectionStorage } from "@bernouy/repository/collections/installations";

async function fixture() {
    const releases = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
            admitCollectionRelease({
                kind: "collection",
                protocol: "ulvia-collection/v1",
                schemaDialect: "ulvia-schema/v1",
                publisherId: "test",
                collectionId: "test/kit",
                version: `1.0.${i}`,
                name: "name",
                locale: "en",
                translations: { en: { name: "Kit" } },
                blocs: [],
                assets: [],
            }),
        ),
    );
    const listed = releases.map(({ release, digest }) => ({
        repositoryId: "test",
        publisherId: release.publisherId,
        collectionId: release.collectionId,
        version: release.version,
        digest,
        name: "Kit",
        description: "",
        blocCount: 0,
        hasTheme: false,
        browserRisk: "none" as const,
        browserRiskDigest: collectionBrowserRiskDigest(collectionBrowserRisk(release)),
        javaScriptBlocCount: 0,
        frameBlocCount: 0,
        externalFrameOrigins: [],
        scriptsWithSameOrigin: false,
    }));
    const store = new CollectionStore(new MemoryCollectionStorage());
    const source: CollectionRepositorySource = {
        id: "test",
        list: async () => listed,
        getMetadata: async (reference) => releases.find(({ digest }) => digest === reference.digest)!.release,
        get: async () => {
            throw new Error("Assets must not be fetched");
        },
    };
    return { source, store, listed };
}

test("legacy catalogue retains every historical release and its order with at most four metadata readers", async () => {
    const f = await fixture();
    const original = f.source.getMetadata.bind(f.source);
    let active = 0;
    let maximum = 0;
    let reads = 0;
    f.source.getMetadata = async (...args) => {
        reads++;
        maximum = Math.max(maximum, ++active);
        try {
            await Bun.sleep(5);
            return original(...args);
        } finally {
            active--;
        }
    };
    const sources = new CollectionSources(f.store, [f.source]);
    const catalogue = await sources.catalogue("site");
    expect(catalogue.releases.map(({ version }) => version)).toEqual(f.listed.map(({ version }) => version));
    expect(maximum).toBe(4);
    expect(active).toBe(0);
    expect(reads).toBe(12);
    await sources.catalogue("other-site");
    expect(reads).toBe(12);
});

test("a metadata failure cancels and drains other workers without starting queued releases", async () => {
    const f = await fixture();
    let active = 0;
    let started = 0;
    f.source.getMetadata = async (reference, signal) => {
        active++;
        started++;
        try {
            if (reference.version === "1.0.0") {
                await Bun.sleep(10);
                throw new Error("source unavailable");
            }
            await new Promise((_, reject) =>
                signal!.addEventListener("abort", () => reject(signal!.reason), { once: true }),
            );
            throw new Error("unreachable");
        } finally {
            active--;
        }
    };
    await expect(new CollectionSources(f.store, [f.source]).catalogue("site")).rejects.toThrow("source unavailable");
    expect(active).toBe(0);
    expect(started).toBe(4);
});

test("a source-list failure cancels and drains other source lists before returning", async () => {
    const f = await fixture();
    let drained = false;
    const blocked = {
        ...f.source,
        id: "blocked",
        list: async (signal?: AbortSignal) => {
            try {
                await new Promise((_, reject) =>
                    signal!.addEventListener("abort", () => reject(signal!.reason), { once: true }),
                );
                return [];
            } finally {
                drained = true;
            }
        },
    };
    f.source.list = async () => {
        await Bun.sleep(5);
        throw new Error("catalogue unavailable");
    };
    await expect(new CollectionSources(f.store, [f.source, blocked]).catalogue("site")).rejects.toThrow(
        "catalogue unavailable",
    );
    expect(drained).toBe(true);
});

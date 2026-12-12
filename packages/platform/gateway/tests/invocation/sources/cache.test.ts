import { expect, test } from "bun:test";
import { SourceMetadataCache } from "@bernouy/cms-gateway/source";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { sourceFixture, emptyReader } from "../../../../sources/tests/fixture";

async function fixture() {
    const sources = await Promise.all(
        ["one", "two", "six"].map(async (name) =>
            admitSourceRelease(await sourceFixture(`example/${name}`), emptyReader),
        ),
    );
    const pins = sources.map((source) => ({
        sourceId: source.release.sourceId,
        version: source.release.version,
        digest: source.digest,
    }));
    const reads: string[] = [];
    const reader = {
        get: async (id: string) => {
            reads.push(id);
            return sources.find(({ release }) => release.sourceId === id) ?? null;
        },
    };
    return { sources, pins, reads, reader };
}

test("native metadata cache bounds entries, canonical bytes and eviction without retaining negative results", async () => {
    const f = await fixture();
    const cache = new SourceMetadataCache(f.reader, { maxEntries: 2, maxBytes: 32 * 1024 * 1024, maxPending: 2 });
    await cache.get(f.pins[0]!);
    await cache.get(f.pins[1]!);
    await cache.get(f.pins[0]!);
    await cache.get(f.pins[2]!);
    expect(f.reads).toHaveLength(3);
    await cache.get(f.pins[1]!);
    expect(f.reads).toHaveLength(4);
    const size = new TextEncoder().encode(f.sources[0]!.canonicalJson).byteLength;
    f.reads.length = 0;
    const small = new SourceMetadataCache(f.reader, { maxEntries: 128, maxBytes: size * 2 - 1, maxPending: 2 });
    await small.get(f.pins[0]!);
    await small.get(f.pins[1]!);
    await small.get(f.pins[0]!);
    expect(f.reads).toHaveLength(3);
    const uncached = new SourceMetadataCache(f.reader, { maxEntries: 0, maxBytes: 1, maxPending: 1 });
    await uncached.get(f.pins[0]!);
    await uncached.get(f.pins[0]!);
    expect(f.reads).toHaveLength(5);
});

test("pending loads coalesce and refuse beyond the bound before issuing another read", async () => {
    const f = await fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const cache = new SourceMetadataCache(
        {
            get: async (id) => {
                await gate;
                return f.reader.get(id);
            },
        },
        { maxEntries: 2, maxBytes: 32 * 1024 * 1024, maxPending: 2 },
    );
    const one = cache.get(f.pins[0]!);
    const shared = cache.get(f.pins[0]!);
    const two = cache.get(f.pins[1]!);
    await expect(cache.get(f.pins[2]!)).rejects.toThrow("BUSY");
    expect(f.reads).toEqual([]);
    release();
    expect(await one).toBe(await shared);
    await two;
    expect(f.reads).toHaveLength(2);
    await cache.get(f.pins[2]!);
    expect(f.reads).toHaveLength(3);
});

test("concurrent immutable metadata loads share a 32 MiB retained-input budget and release it after refusal", async () => {
    const records = new Map<string, AdmittedSourceRelease>();
    const reader = { get: async (id: string) => records.get(id) ?? null };
    const make = async (id: string, parent?: AdmittedSourceRelease) => {
        const value = await sourceFixture(`example/${id}`);
        const source = await admitSourceRelease(
            {
                ...value,
                capabilities: value.capabilities.map((cap) => ({
                    ...cap,
                    id: `notes.${id}`,
                    output: {
                        type: "string",
                        maxLength: 4096,
                        enum: Array.from({ length: 128 }, (_, n) => `${n}${"x".repeat(4090)}`),
                    },
                    bindings: cap.bindings.map((binding) => ({ ...binding, path: `/${id}` })),
                })),
                ...(parent
                    ? {
                          extends: {
                              sourceId: parent.release.sourceId,
                              version: parent.release.version,
                              digest: parent.digest,
                          },
                      }
                    : {}),
            },
            reader,
        );
        records.set(source.release.sourceId, source);
        return source;
    };
    let parent: AdmittedSourceRelease | undefined;
    for (let index = 0; index < 18; index++) {
        parent = await make(`node${index}`, parent);
    }
    const sources = [];
    for (let index = 0; index < 4; index++) {
        sources.push(await make(`leaf${index}`, parent));
    }
    const cache = new SourceMetadataCache(reader);
    const pins = sources.map((source) => ({
        sourceId: source.release.sourceId,
        version: source.release.version,
        digest: source.digest,
    }));
    const outcomes = await Promise.allSettled(pins.map((pin) => cache.get(pin)));
    expect(outcomes.some((outcome) => outcome.status === "rejected")).toBe(true);
    const rejected = outcomes.findIndex((outcome) => outcome.status === "rejected");
    expect((await cache.get(pins[rejected]!)).source.digest).toBe(pins[rejected]!.digest);
}, 30_000);

import { expect, test } from "bun:test";
import { ImmutableJsonCache } from "../../../../src/repository/filesystem/core/immutableJsonCache";

test("metadata cache projections do not clone or expose the full cached document", () => {
    const cache = new ImmutableJsonCache<{ small: { count: number }; large: number[] }>();
    const value = { small: { count: 1 }, large: Array.from({ length: 100 }, (_, i) => i) };
    cache.set("a", "canonical", value);
    value.small.count = 99;
    const selected = cache.project("a", "canonical", (stored) => stored.small)!;
    expect(selected).toEqual({ count: 1 });
    selected.count = 5;
    expect(cache.project("a", "canonical", (stored) => stored.small)).toEqual({ count: 1 });
    expect(cache.project("a", "changed bytes", (stored) => stored.small)).toBeNull();
    expect(cache.get("a", "canonical")).toBeNull();
});

test("metadata cache evicts by payload budget and does not retain oversized entries", () => {
    const cache = new ImmutableJsonCache<string>(10, 20);
    cache.set("a", "123", "123");
    cache.set("b", "123", "123");
    expect(cache.get("a", "123")).toBeNull();
    expect(cache.get("b", "123")).toBe("123");
    cache.set("large", "x".repeat(100), "large");
    expect(cache.get("large", "x".repeat(100))).toBeNull();
});

import { VerifiedCollectionDocuments } from "repository/repository/filesystem/artifacts/discovery/verifiedDocuments";
import type { CollectionDigest } from "repository/collections/interfaces/CollectionAdmission";
const digest = `sha256:${"1".repeat(64)}` as CollectionDigest;

test("verification proofs are bounded by count and bytes, use LRU and never accept changed bytes or paths", () => {
    const cache = new VerifiedCollectionDocuments(2, 1024);
    cache.set("a", digest);
    cache.set("b", digest);
    expect(cache.get("a", digest)).toBe(digest);
    cache.set("c", digest);
    expect(cache.get("b", digest)).toBeUndefined();
    expect(cache.get("a", digest)).toBe(digest);
    expect(cache.get("a", "changed")).toBeUndefined();
    expect(cache.get("a", digest)).toBeUndefined();
    expect(cache.get("foreign", digest)).toBeUndefined();
    cache.delete("c");
    expect(cache.get("c", digest)).toBeUndefined();
    const bytes = new VerifiedCollectionDocuments(10, 80);
    bytes.set("a", digest);
    bytes.set("b", digest);
    expect(bytes.get("a", digest)).toBeUndefined();
    expect(bytes.get("b", digest)).toBe(digest);
    bytes.set("long".repeat(100), digest);
    expect(bytes.get("long".repeat(100), digest)).toBeUndefined();
    expect(() => new VerifiedCollectionDocuments(257)).toThrow();
    expect(() => new VerifiedCollectionDocuments(1, 0)).toThrow();
});

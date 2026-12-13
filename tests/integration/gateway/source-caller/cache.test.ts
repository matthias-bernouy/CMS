import { expect, test } from "bun:test";
import { getOrGenerateEntryAsync } from "@bernouy/http-runner";
import { nativeContentCaches } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/content/native/cache";

const entry = (size = 1) => ({
    raw: new Uint8Array(size),
    brotli: new Uint8Array(size),
    gzip: new Uint8Array(size),
    hash: "fixture",
    contentType: "image/svg+xml",
});
test("native Content cache bounds epochs, entries and compressed bytes, keeping deletion accounting exact", () => {
    const caches = nativeContentCaches();
    const first = caches("head-1");
    first.set("first", entry());
    expect(caches("head-1")).toBe(first);
    for (let index = 0; index < 256; index++) {
        first.set(String(index), entry());
    }
    expect(first.get("first")).toBeNull();
    first.set("large", entry(5 * 1024 * 1024));
    first.set("second-large", entry(5 * 1024 * 1024));
    expect(first.get("large")).toBeNull();
    first.set("too-large", entry(6 * 1024 * 1024));
    expect(first.get("too-large")).toBeNull();
    first.deleteMatching((key) => key.endsWith("large"));
    first.set("final", entry(5 * 1024 * 1024));
    expect(first.get("final")).not.toBeNull();
    for (let index = 2; index <= 5; index++) {
        caches(`head-${index}`);
    }
    expect(caches("head-1")).not.toBe(first);
});

test("native Content fills coalesce within an epoch; old pending and failed loads cannot poison a successor", async () => {
    const caches = nativeContentCaches();
    const previous = caches("before");
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
        release = resolve;
    });
    let calls = 0;
    const load = async () => {
        calls++;
        await blocked;
        return entry();
    };
    const a = getOrGenerateEntryAsync("svg", previous, load);
    const b = getOrGenerateEntryAsync("svg", previous, load);
    const next = caches("after");
    expect(next.get("svg")).toBeNull();
    release();
    expect(await a).toBe(await b);
    expect(calls).toBe(1);
    expect(next.get("svg")).toBeNull();
    await expect(
        getOrGenerateEntryAsync("svg", next, async () => {
            throw new Error("Unavailable");
        }),
    ).rejects.toThrow("Unavailable");
    expect(await getOrGenerateEntryAsync("svg", next, async () => entry())).toBe(next.get("svg"));
});

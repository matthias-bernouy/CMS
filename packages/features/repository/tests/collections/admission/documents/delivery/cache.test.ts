import { expect, test } from "bun:test";
import { setup, request } from "./fixture";

test("warm document resources read only the two revision fences and invalidate after a site change", async () => {
    const { store, handler, path, example } = await setup();
    const originalRead = store.readInstalled.bind(store),
        originalRevision = store.revision.bind(store);
    let reads = 0,
        revisions = 0;
    store.readInstalled = async (...args) => {
        reads++;
        return originalRead(...args);
    };
    store.revision = async (...args) => {
        revisions++;
        return originalRevision(...args);
    };
    const url = path("examples", example.id, "desktop");
    expect((await handler(request(url))).status).toBe(200);
    expect(reads).toBe(1);
    reads = 0;
    revisions = 0;
    expect((await handler(request(url))).status).toBe(200);
    expect(reads).toBe(0);
    expect(revisions).toBe(2);
    await store.saveTexts("site", "atlas.official/atlas", 1, {});
    expect((await handler(request(url))).status).toBe(200);
    expect(reads).toBe(1);
});

test("entry eviction bounds retained documents and locale is part of the key", async () => {
    const { store, handler, path, example } = await setup();
    let reads = 0;
    const original = store.readInstalled.bind(store);
    store.readInstalled = async (...args) => {
        reads++;
        return original(...args);
    };
    for (const locale of ["en-US", "en-GB", "en-CA", "en-AU", "fr", "fr-CA", "de", "es", "it"]) {
        expect((await handler(request(path("examples", example.id, "desktop", locale)))).status).toBe(200);
    }
    expect(reads).toBe(9);
    expect((await handler(request(path("examples", example.id, "desktop", "en-US")))).status).toBe(200);
    expect(reads).toBe(10);
});

test("concurrent loads are bounded and failed loads do not poison later attempts", async () => {
    const { store, handler, path, example } = await setup();
    const original = store.readInstalled.bind(store);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    store.readInstalled = async (...args) => {
        await gate;
        return original(...args);
    };
    const active = ["en-US", "fr", "de", "es"].map((locale) =>
        handler(request(path("examples", example.id, "desktop", locale))),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect((await handler(request(path("examples", example.id, "desktop", "it")))).status).toBe(503);
    release();
    expect((await Promise.all(active)).every((result) => result.status === 200)).toBe(true);
    store.readInstalled = async () => {
        throw new Error("Unavailable");
    };
    expect((await handler(request(path("examples", example.id, "desktop", "pt")))).status).toBe(503);
    store.readInstalled = original;
    expect((await handler(request(path("examples", example.id, "desktop", "pt")))).status).toBe(200);
});

test("revision failures and an installation change during rendering refuse without serving stale bytes", async () => {
    const { store, handler, path, example } = await setup();
    const url = path("examples", example.id, "desktop");
    const read = store.readInstalled.bind(store),
        revision = store.revision.bind(store);
    store.revision = async () => {
        throw new Error("Unavailable");
    };
    expect((await handler(request(url))).status).toBe(503);
    store.revision = revision;
    store.readInstalled = async (...args) => {
        const result = await read(...args);
        await store.saveTexts("site", "atlas.official/atlas", 1, {});
        return result;
    };
    expect((await handler(request(url))).status).toBe(503);
    store.readInstalled = read;
    expect((await handler(request(url))).status).toBe(200);
});

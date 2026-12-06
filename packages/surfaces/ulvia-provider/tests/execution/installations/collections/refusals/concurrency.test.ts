import { expect, spyOn, test } from "bun:test";
import { release, refusalFixture } from "./fixture";

test("revision mismatch and a lost atomic compare-and-set are distinct from dependency failures", async () => {
    const f = await refusalFixture(true);
    await expect(f.invoke("install-collections", { ...f.input, expectedRevision: 0 })).rejects.toMatchObject({
        code: "REVISION_CONFLICT",
        output: { reason: "REVISION_CHANGED", expectedRevision: 0, actualRevision: 1 },
    });
    const before = await f.storage.readSite("default");
    const write = spyOn(f.storage, "compareAndSet").mockResolvedValue(false);
    await expect(f.invoke("install-collection")).rejects.toMatchObject({
        code: "REVISION_CONFLICT",
        output: { reason: "REVISION_CHANGED", expectedRevision: 1 },
    });
    expect(write).toHaveBeenCalledTimes(1);
    expect(await f.storage.readSite("default")).toEqual(before);
    write.mockRestore();
    expect(await f.invoke("install-collections")).toMatchObject({ revision: 2 });
    await expect(f.invoke("install-collection", { ...f.input, expectedRevision: 2 })).rejects.toMatchObject({
        code: "INVALID_STATE",
        output: { reason: "ALREADY_INSTALLED", collectionId: "ulvia/consumer" },
    });
});

test("a concurrent installation during staging reports its observed revision before evaluating a stale dependency graph", async () => {
    const f = await refusalFixture();
    const interloper = await f.store.importRelease(release("interloper"));
    const get = f.store.getRelease.bind(f.store);
    const read = spyOn(f.store, "getRelease").mockImplementationOnce(async (digest) => {
        await f.store.install("default", interloper.digest, 1);
        return get(digest);
    });
    await expect(f.invoke("install-collections")).rejects.toMatchObject({
        code: "REVISION_CONFLICT",
        output: { reason: "REVISION_CHANGED", expectedRevision: 1, actualRevision: 2 },
    });
    read.mockRestore();
    const snapshot = await f.store.snapshot("default");
    expect(snapshot.revision).toBe(2);
    expect(snapshot.collections.map(({ collectionId }) => collectionId).sort()).toEqual([
        "ulvia/foundation",
        "ulvia/interloper",
    ]);
});

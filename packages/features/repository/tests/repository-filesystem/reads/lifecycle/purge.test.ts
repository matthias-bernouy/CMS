import { expect, test } from "bun:test";
import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { assetFileName } from "repository/repository/filesystem/core/assetFiles";
import { fixture, coordinate } from "./fixture";
import { FilesystemCollectionLifecycle } from "repository/repository/filesystem/mutations/lifecycle/service";
import {
    CollectionLifecycleStorage,
    hasCollectionArchiveWork,
} from "repository/repository/filesystem/mutations/lifecycle/storage";

test("expiry purges one version and its bytes, reserves its identity and preserves other versions", async () => {
    const f = await fixture();
    try {
        const first = await f.add();
        await f.add("1.1.0");
        await f.lifecycle.change({ ...coordinate, version: "1.0.0", expectedRevision: 0, reason: "Expired" }, true);
        await f.lifecycle.purgeDue();
        expect(await f.repository.getMetadata("publisher", "publisher/kit", "1.0.0")).not.toBeNull();
        f.advance(30);
        const resumed = new FilesystemCollectionLifecycle(f.root, () => f.index.invalidate(), 30, f.now);
        await resumed.purgeDue();
        await resumed.close();
        expect(await f.repository.getMetadata("publisher", "publisher/kit", "1.0.0")).toBeNull();
        expect(await f.repository.getMetadata("publisher", "publisher/kit", "1.1.0")).not.toBeNull();
        expect(await f.sources.get("publisher", "publisher/kit", "1.0.0")).toBeNull();
        expect(
            await Bun.file(
                join(f.root, "assets", "collections", first.digest.slice(7), assetFileName("mark.svg")),
            ).exists(),
        ).toBe(false);
        expect((await f.lifecycle.get({ ...coordinate, version: "1.0.0" })).versions[0]!.status).toBe("deleted");
        await expect(f.repository.store(first)).rejects.toThrow("cannot be published");
        expect(await hasCollectionArchiveWork(f.root)).toBe(false);
    } finally {
        await f.close();
    }
});

test("retained dependencies block purge until removed, then the whole collection is deleted", async () => {
    const f = await fixture();
    try {
        await f.add();
        await f.add("1.1.0");
        await f.add("1.0.0", {
            collectionId: "publisher/consumer",
            dependencies: [
                {
                    ...coordinate,
                    versionRange: "^1.0.0",
                    imports: { blocs: [], themeTokens: [], assets: [{ id: "mark.svg" }] },
                },
            ],
        });
        await f.lifecycle.change({ ...coordinate, expectedRevision: 0, reason: "Retire" }, true);
        f.advance(31);
        await f.lifecycle.purgeDue();
        expect((await f.lifecycle.get(coordinate)).collection.blockers[0]).toContain("publisher/consumer");
        expect(await f.repository.get("publisher", "publisher/kit", "1.0.0")).not.toBeNull();
        await rm(join(f.root, "releases", "publisher", "consumer"), { recursive: true });
        const resumed = new FilesystemCollectionLifecycle(f.root, () => f.index.invalidate(), 30, f.now);
        await resumed.purgeDue();
        await resumed.close();
        expect((await f.lifecycle.get(coordinate)).collection.status).toBe("deleted");
        expect(await readdir(join(f.root, "releases", "publisher", "kit"))).toEqual([]);
        await expect(f.add("2.0.0")).rejects.toThrow("cannot be published");
    } finally {
        await f.close();
    }
});

test("cleanup failure retains purging visibility and is replayed after restart", async () => {
    const f = await fixture();
    try {
        await f.add();
        await f.lifecycle.change({ ...coordinate, expectedRevision: 0, reason: "Retire" }, true);
        const source = join(f.root, "source-snapshots", "publisher", "kit", "1.0.0.json");
        const bytes = await readFile(source);
        await rm(source);
        await mkdir(source);
        f.advance(31);
        await expect(f.lifecycle.purgeDue()).rejects.toThrow();
        expect((await f.lifecycle.get(coordinate)).collection.status).toBe("purging");
        expect(await f.repository.getMetadata("publisher", "publisher/kit", "1.0.0")).toBeNull();
        await expect(f.lifecycle.change({ ...coordinate, expectedRevision: 2 }, false)).rejects.toThrow("deletion");
        await rm(source, { recursive: true });
        expect(bytes.length).toBeGreaterThan(0);
        const resumed = new FilesystemCollectionLifecycle(f.root, () => f.index.invalidate(), 30, f.now);
        await resumed.purgeDue();
        await resumed.close();
        expect((await new CollectionLifecycleStorage(f.root).read(coordinate))!.collection!.status).toBe("deleted");
    } finally {
        await f.close();
    }
});

test("an earlier version expiry does not prevent the later whole-collection purge", async () => {
    const f = await fixture();
    try {
        await f.add();
        await f.add("1.1.0");
        await f.lifecycle.change({ ...coordinate, version: "1.0.0", expectedRevision: 0, reason: "Old version" }, true);
        f.advance(10);
        await f.lifecycle.change({ ...coordinate, expectedRevision: 1, reason: "Entire collection" }, true);
        f.advance(21);
        await f.lifecycle.purgeDue();
        const partial = await f.lifecycle.get(coordinate);
        expect(partial.collection.status).toBe("archived");
        expect(partial.versions.map(({ status }) => status)).toEqual(["deleted", "archived"]);
        f.advance(10);
        await f.lifecycle.purgeDue();
        const deleted = await f.lifecycle.get(coordinate);
        expect(deleted.collection.status).toBe("deleted");
        expect(deleted.versions.every(({ status }) => status === "deleted")).toBe(true);
    } finally {
        await f.close();
    }
});

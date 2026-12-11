import { expect, test } from "bun:test";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, coordinate } from "./fixture";
import { FilesystemCollectionLifecycle } from "repository/repository/filesystem/mutations/lifecycle/service";
import { hasCollectionArchiveWork } from "repository/repository/filesystem/mutations/lifecycle/storage";

test("dependency evidence bounds directory work, metadata count and loaded volume without reading assets", async () => {
    const f = await fixture();
    try {
        const artifact = await f.add();
        f.repository.getAsset = async () => {
            throw new Error("Dependency evidence must not hydrate assets");
        };
        await expect(f.repository.listMetadata({ maxEntries: 2 })).rejects.toThrow("directory scan");
        await expect(f.repository.listMetadata({ maxDocuments: 0 })).rejects.toThrow("inventory");
        await expect(f.repository.listMetadata({ maxBytes: 1 })).rejects.toThrow("inventory");
        const rows = await f.repository.listMetadata({ maxEntries: 3, maxDocuments: 1, maxBytes: 1048576 });
        expect(rows.map(({ digest }) => digest)).toEqual([artifact.digest]);
    } finally {
        await f.close();
    }
});

test("idle maintenance and stale requests preserve warmed discovery until state actually changes", async () => {
    const f = await fixture();
    let invalidations = 0;
    const lifecycle = new FilesystemCollectionLifecycle(
        f.root,
        () => {
            invalidations++;
            f.index.invalidate();
        },
        30,
        f.now,
    );
    try {
        await f.add();
        const input = { ...coordinate, expectedRevision: 0, reason: "Review" };
        await lifecycle.change(input, true);
        expect(invalidations).toBe(1);
        await lifecycle.purgeDue();
        await expect(lifecycle.change(input, true)).rejects.toThrow("revision");
        expect(invalidations).toBe(1);
        f.advance(31);
        await lifecycle.purgeDue();
        expect(invalidations).toBe(3);
        expect((await lifecycle.get(coordinate)).collection.status).toBe("deleted");
    } finally {
        await lifecycle.close();
        await f.close();
    }
});

test("missing mandatory persisted archive fields refuse without repairing stored data", async () => {
    const f = await fixture();
    try {
        await f.add();
        await f.lifecycle.change({ ...coordinate, expectedRevision: 0, reason: "Review" }, true);
        const directory = join(f.root, "metadata", "collection-lifecycle", "records");
        const path = join(directory, (await readdir(directory))[0]!);
        const state = JSON.parse(await readFile(path, "utf8"));
        delete state.collection.purgeAfter;
        const bytes = JSON.stringify(state);
        await writeFile(path, bytes);
        await expect(f.lifecycle.get(coordinate)).rejects.toThrow();
        expect(await readFile(path, "utf8")).toBe(bytes);
    } finally {
        await f.close();
    }
});

test("purge bounds compatibility writes and physical cleanup to 25 versions before resuming after restart", async () => {
    const f = await fixture();
    try {
        for (let index = 0; index < 26; index++) {
            await f.add(`1.0.${index}`);
        }
        await f.lifecycle.change({ ...coordinate, expectedRevision: 0, reason: "Retire" }, true);
        f.advance(31);
        await f.lifecycle.purgeDue();
        const partial = await f.lifecycle.get(coordinate);
        expect(partial.collection.status).toBe("purging");
        expect(partial.versions.filter(({ status }) => status === "deleted")).toHaveLength(25);
        expect(partial.versions.filter(({ status }) => status === "purging")).toHaveLength(1);
        const history = join(f.root, "metadata", "collection-history", "publisher", "kit");
        expect(await readdir(history)).toHaveLength(25);
        expect(await readdir(join(f.root, "releases", "publisher", "kit"))).toHaveLength(1);
        const resumed = new FilesystemCollectionLifecycle(f.root, () => f.index.invalidate(), 30, f.now);
        try {
            await resumed.purgeDue();
        } finally {
            await resumed.close();
        }
        expect((await f.lifecycle.get(coordinate)).collection.status).toBe("deleted");
        expect(await readdir(history)).toHaveLength(26);
        expect(await readdir(join(f.root, "releases", "publisher", "kit"))).toEqual([]);
    } finally {
        await f.close();
    }
});

test("terminal cleanup reconciles a stranded work hint without rewriting deletion state", async () => {
    const f = await fixture();
    try {
        await f.add();
        await f.lifecycle.change({ ...coordinate, expectedRevision: 0, reason: "Retire" }, true);
        f.advance(31);
        await f.lifecycle.purgeDue();
        const directory = join(f.root, "metadata", "collection-lifecycle");
        const name = (await readdir(join(directory, "records")))[0]!;
        const record = join(directory, "records", name);
        const bytes = await readFile(record, "utf8");
        // Simulate process death after the deleted state rename, before hint removal.
        await writeFile(join(directory, "work", name), JSON.stringify(coordinate));
        expect(await hasCollectionArchiveWork(f.root)).toBe(true);
        await f.lifecycle.purgeDue();
        expect(await hasCollectionArchiveWork(f.root)).toBe(false);
        expect(await readFile(record, "utf8")).toBe(bytes);
    } finally {
        await f.close();
    }
});

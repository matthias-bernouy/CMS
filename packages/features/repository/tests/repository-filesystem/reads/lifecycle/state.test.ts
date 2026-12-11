import { expect, test } from "bun:test";
import { fixture, coordinate, DAY } from "./fixture";
import { RepositorySearch } from "repository/repository/search/core/service";
import { FilesystemRepositorySearchSource } from "repository/repository/search/sources/filesystem";

test("version archive hides discovery and search while exact assets survive until restoration", async () => {
    const f = await fixture();
    const search = new RepositorySearch(new FilesystemRepositorySearchSource(f.root, f.index));
    try {
        await f.add();
        await f.add("1.1.0");
        expect((await f.index.latestCollectionReferences("stable"))[0]!.version).toBe("1.1.0");
        expect(
            (await search.search({ query: "Kit" })).results.some(({ reference }) => reference.version === "1.1.0"),
        ).toBe(true);
        const archived = await f.lifecycle.change(
            { ...coordinate, version: "1.1.0", expectedRevision: 0, reason: "Review" },
            true,
        );
        expect(archived.versions[0]).toMatchObject({
            status: "archived",
            purgeAfter: new Date(f.now() + 30 * DAY).toISOString(),
        });
        expect((await f.index.latestCollectionReferences("stable"))[0]!.version).toBe("1.0.0");
        expect(
            (await search.search({ query: "Kit" })).results.every(({ reference }) => reference.version !== "1.1.0"),
        ).toBe(true);
        expect(await f.repository.get("publisher", "publisher/kit", "1.1.0")).not.toBeNull();
        expect(await f.repository.getAsset("publisher", "publisher/kit", "1.1.0", "mark.svg")).not.toBeNull();
        await f.lifecycle.change({ ...coordinate, version: "1.1.0", expectedRevision: 1 }, false);
        expect((await f.index.latestCollectionReferences("stable"))[0]!.version).toBe("1.1.0");
    } finally {
        await search.close();
        await f.close();
    }
});

test("collection restoration preserves independent version archives and publication is fenced", async () => {
    const f = await fixture();
    try {
        await f.add();
        await f.add("1.1.0");
        await f.lifecycle.change({ ...coordinate, version: "1.0.0", expectedRevision: 0, reason: "Old version" }, true);
        await f.lifecycle.change({ ...coordinate, expectedRevision: 1, reason: "Whole collection" }, true);
        expect(await f.index.list("collections")).toEqual([]);
        await expect(f.add("1.2.0")).rejects.toThrow("cannot be published");
        await expect(
            f.lifecycle.change({ ...coordinate, version: "1.0.0", expectedRevision: 2 }, false),
        ).rejects.toThrow("Restore the collection");
        await f.lifecycle.change({ ...coordinate, expectedRevision: 2 }, false);
        expect((await f.lifecycle.get(coordinate)).versions.map(({ status }) => status)).toEqual([
            "archived",
            "active",
        ]);
        expect((await f.index.list("collections")).map(({ version }) => version)).toEqual(["1.1.0"]);
        await f.add("1.2.0");
    } finally {
        await f.close();
    }
});

test("stale revisions, invalid coordinates and expired restoration leave archive state unchanged", async () => {
    const f = await fixture();
    try {
        await f.add();
        await f.add("1.1.0");
        const page = await f.lifecycle.get({ ...coordinate, limit: 1 });
        const archived = await f.lifecycle.change(
            { ...coordinate, version: "1.0.0", expectedRevision: 0, reason: "Review" },
            true,
        );
        await expect(f.lifecycle.get({ ...coordinate, cursor: page.nextCursor, limit: 1 })).rejects.toThrow("cursor");
        await expect(f.lifecycle.change({ ...coordinate, expectedRevision: 0, reason: "Stale" }, true)).rejects.toThrow(
            "revision",
        );
        await expect(
            f.lifecycle.change({ ...coordinate, collectionId: "../escape", expectedRevision: 1 }, false),
        ).rejects.toThrow("coordinate");
        expect(await f.lifecycle.get({ ...coordinate, version: "1.0.0" })).toEqual(archived);
        f.advance(30);
        await expect(
            f.lifecycle.change({ ...coordinate, version: "1.0.0", expectedRevision: 1 }, false),
        ).rejects.toThrow("restorable");
        expect((await f.lifecycle.get(coordinate)).revision).toBe(1);
    } finally {
        await f.close();
    }
});

test("concurrent archive and restore operations commit only one revision", async () => {
    const f = await fixture();
    try {
        await f.add();
        const request = { ...coordinate, expectedRevision: 0, reason: "Review" };
        const outcomes = await Promise.allSettled([
            f.lifecycle.change(request, true),
            f.lifecycle.change(request, true),
        ]);
        expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
        const restored = await Promise.allSettled([
            f.lifecycle.change({ ...coordinate, expectedRevision: 1 }, false),
            f.lifecycle.change({ ...coordinate, expectedRevision: 1 }, false),
        ]);
        expect(restored.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
        expect((await f.lifecycle.get(coordinate)).revision).toBe(2);
        expect((await f.lifecycle.get(coordinate)).collection.status).toBe("active");
    } finally {
        await f.close();
    }
});

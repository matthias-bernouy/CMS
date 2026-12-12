import { afterEach, expect, test, spyOn } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LocalSourceReleases, InMemorySourceCatalogue, planSourcePublications } from "@bernouy/repository/sources";
import { LocalRepositoryYanks, LocalArtifactFiles } from "@bernouy/repository/repository/filesystem";
import { sourceFixture } from "./fixture";

const roots: string[] = [];
afterEach(async () => {
    for (const root of roots.splice(0)) {
        await rm(root, { recursive: true, force: true });
    }
});

for (const adapter of ["memory", "filesystem"] as const) {
    test(`${adapter}: immutable source publication, missing dependency refusal and exact replay`, async () => {
        const root = await mkdtemp(join(tmpdir(), "ulvia-source-catalogue-"));
        roots.push(root);
        const catalogue = adapter === "memory" ? new InMemorySourceCatalogue() : new LocalSourceReleases(root);
        const dependent = await sourceFixture("example/dependent", {
            requires: [
                { sourceId: "example/notes", capabilityId: "notes.available", versionRange: "^1.0.0", optional: false },
            ],
        });
        await expect(catalogue.publish(dependent)).rejects.toThrow("requirement is unavailable");
        expect((await catalogue.page({ limit: 10 })).items).toHaveLength(0);
        const original = await sourceFixture();
        const plan = await planSourcePublications(catalogue, [dependent, original]);
        expect(plan.map(({ release }) => release.sourceId)).toEqual(["example/notes", "example/dependent"]);
        for (const source of plan) {
            await catalogue.publish(source);
        }
        expect((await catalogue.publish(original)).added).toBe(false);
        await expect(
            catalogue.publish(await sourceFixture("example/notes", { origin: "https://different.example.com" })),
        ).rejects.toThrow("Immutable");
        expect((await catalogue.get("example/notes", "1.0.0"))?.digest).toBe(original.digest);
        expect(await catalogue.get("other/notes", "1.0.0")).toBeNull();
        expect(await catalogue.readAsset(original.digest, "docs/overview.md").then((asset) => asset?.text())).toBe(
            "# Notes\n\nRead the available notes.\n",
        );
        expect(await catalogue.readAsset(original.digest, "../secret")).toBeNull();
    });
}

test("filesystem pagination hydrates only the selected source page and no document assets", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-pages-"));
    roots.push(root);
    const catalogue = new LocalSourceReleases(root);
    for (const id of ["alpha", "beta", "gamma"]) {
        await catalogue.publish(await sourceFixture(`example/${id}`));
    }
    const reads = spyOn(LocalArtifactFiles.prototype, "get");
    const assets = spyOn(LocalArtifactFiles.prototype, "fixture");
    try {
        const first = await catalogue.page({ limit: 1 });
        expect(first.items.map(({ release }) => release.sourceId)).toEqual(["example/alpha"]);
        expect(reads).toHaveBeenCalledTimes(1);
        expect(assets).toHaveBeenCalledTimes(0);
        const second = await catalogue.page({ limit: 1, after: first.nextCursor });
        expect(second.items.map(({ release }) => release.sourceId)).toEqual(["example/beta"]);
        const third = await catalogue.page({ limit: 1, after: second.nextCursor });
        expect(third.items.map(({ release }) => release.sourceId)).toEqual(["example/gamma"]);
        expect(third.nextCursor).toBeUndefined();
        await expect(catalogue.page({ limit: 101 })).rejects.toThrow("page size");
    } finally {
        reads.mockRestore();
        assets.mockRestore();
    }
});

test("forged admission fields cannot hide mandatory dependencies or mutate the catalogue", async () => {
    const catalogue = new InMemorySourceCatalogue();
    const source = await sourceFixture("example/dependent", {
        requires: [
            { sourceId: "example/absent", versionRange: "^1.0.0", capabilityId: "notes.available", optional: false },
        ],
    });
    const forged = { ...source, release: { ...source.release, requires: [] } };
    await expect(catalogue.publish(forged)).rejects.toThrow();
    expect(await catalogue.page({ limit: 1 })).toEqual({ items: [] });
});
test("withdrawal blocks new Source dependencies while preserving exact historical replay", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-withdrawal-"));
    roots.push(root);
    const catalogue = new LocalSourceReleases(root);
    const base = await sourceFixture();
    await catalogue.publish(base);
    const yanks = new LocalRepositoryYanks(root);
    await yanks.set("source", "example", "example/notes", "1.0.0", "Withdraw test witness");
    const child = await sourceFixture("example/child", {
        requires: [
            { sourceId: "example/notes", capabilityId: "notes.available", versionRange: "^1.0.0", optional: false },
        ],
    });
    await expect(catalogue.publish(child)).rejects.toThrow("requirement is unavailable");
    expect(await catalogue.get("example/child", "1.0.0")).toBeNull();
    expect((await catalogue.publish(base)).added).toBe(false);
});

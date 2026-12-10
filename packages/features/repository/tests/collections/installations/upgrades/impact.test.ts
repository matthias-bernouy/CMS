import { expect, test } from "bun:test";
import { createCmsSiteBloc, InMemoryContentRepository, publishCmsSiteBloc } from "@bernouy/content";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import { prepareCollectionUpgrade } from "repository/collections/installations/upgrades/planning/plan";
import { siteUsageInventory } from "repository/collections/installations/upgrades/usage/inventory";
import { collectionDocument } from "../../fixtures";
import { siteUsage } from "repository/application/installations/core/collections/queries";
import { inventoryFromSnapshot } from "repository/collections/installations/upgrades/usage/inventory";
import { graphSnapshot } from "./usage/fixture";

test("preflight identifies direct Pages and site composition consumers without changing site state", async () => {
    const repository = new InMemoryContentRepository();
    const collections = new CollectionStore(new MemoryCollectionStorage());
    const previous = await collections.importRelease(collectionDocument());
    await collections.install("site", previous.digest, 0);
    const panel = previous.release.blocs[0]!.id;
    const created = await createCmsSiteBloc(repository, {
        tag: "site-navigation",
        name: "Navigation",
        group: "Documentation",
        content: `<div cms-bloc="${panel}"></div>`,
    });
    await publishCmsSiteBloc(repository, { tag: created.tag, revision: 1 });
    await repository.insertPage("/direct", "Direct", `<div cms-bloc="${panel}"></div>`);
    await repository.insertPage("/indirect", "Indirect", `<div cms-bloc="${created.tag}"></div>`);
    const before = { pages: await repository.getAllPages(), blocs: await repository.getBlocRecords() };
    const inventory = await siteUsageInventory(repository, collections, "site", [], []);
    const uses = inventory.references.filter((reference) => reference.type === "resource" && reference.id === panel);
    expect(inventory.complete).toBe(true);
    expect(uses.some(({ location }) => location.includes("/direct"))).toBe(true);
    expect(uses.some(({ location }) => location.includes("/indirect"))).toBe(true);
    expect(uses.some(({ location }) => location.startsWith("local-bloc:site-navigation/draft/structure"))).toBe(true);
    expect(uses.some(({ location }) => location.startsWith("local-bloc:site-navigation/published/structure"))).toBe(
        true,
    );
    expect(uses.some(({ location, scope }) => location.startsWith("collection:") && scope === "catalogue")).toBe(true);
    expect(uses.some((use) => use.consumer?.kind === "page" && use.consumer.revision === 1)).toBe(true);
    expect(uses.some((use) => use.consumer?.kind === "bloc" && use.consumer.publishedRevision === 1)).toBe(true);
    expect(
        uses.some(
            (use) =>
                use.consumer?.kind === "collection" &&
                use.consumer.version === "1.0.0" &&
                use.consumer.digest === previous.digest,
        ),
    ).toBe(true);

    const next = await collections.importRelease({ ...previous.release, version: "2.0.0", blocs: [], examples: [] });
    const plan = await prepareCollectionUpgrade(repository, collections, "site", [{ digest: next.digest }], {
        contributors: [],
        requiredConsumers: [],
        validateCapabilities: async () => [],
    });
    expect(plan.status).toBe("blocked");
    expect(plan.source).toEqual([
        { collectionId: previous.release.collectionId, version: "1.0.0", digest: previous.digest },
    ]);
    expect(plan.issues.some(({ code, location }) => code === "missing-resource" && location.includes("/direct"))).toBe(
        true,
    );
    expect(
        plan.issues.some(
            ({ code, location }) => code === "missing-resource" && location.startsWith("local-bloc:site-navigation"),
        ),
    ).toBe(true);
    expect(await repository.getAllPages()).toEqual(before.pages);
    expect(await repository.getBlocRecords()).toEqual(before.blocs);
    expect(await collections.revision("site")).toBe(1);
});

test("resource and consumer filters paginate one stable snapshot and cannot reuse a cursor for another filter", async () => {
    const snapshot = await graphSnapshot(3, 3);
    const inventory = inventoryFromSnapshot("site-a", snapshot, []);
    const upgrades = {
        inventory: async (siteId: string) => {
            expect(siteId).toBe("site-a");
            return inventory;
        },
    };
    const filter = { resourceId: "atlas-dofficial--atlas--node-0", consumerKind: "page" as const, limit: 1 };
    const first = await siteUsage(upgrades, "site-a", filter);
    expect(first.total).toBe(3);
    expect(first.references).toHaveLength(1);
    expect(first.references[0]?.consumer).toMatchObject({
        kind: "page",
        id: "page-0",
        path: "/demo-0",
        state: "published",
    });
    const second = await siteUsage(upgrades, "site-a", { ...filter, cursor: first.cursor });
    expect(second.references[0]?.consumer?.id).not.toBe(first.references[0]?.consumer?.id);
    await expect(
        siteUsage(upgrades, "site-a", {
            ...filter,
            resourceId: "atlas-dofficial--atlas--node-1",
            cursor: first.cursor,
        }),
    ).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    const changed = { inventory: async () => ({ ...inventory, digest: `sha256:${"a".repeat(64)}` }) };
    await expect(siteUsage(changed, "site-a", { ...filter, cursor: first.cursor })).rejects.toMatchObject({
        code: "REVISION_CONFLICT",
    });
});

test.each([false, true])(
    "draft and published references retain their own revision even with ambiguous renamed paths: %s",
    async (renamed) => {
        const snapshot = await graphSnapshot(1);
        snapshot.pages[0] = { ...snapshot.pages[0]!, revision: 3, visible: true };
        snapshot.pages.push({
            ...snapshot.pages[0],
            revision: 4,
            visible: false,
            ...(renamed ? { path: `${snapshot.pages[0].path}/published/moved` } : {}),
        });
        const inventory = inventoryFromSnapshot("site", snapshot, []);
        const pages = inventory.references.filter((reference) => reference.consumer?.kind === "page");
        expect(pages.some((reference) => reference.consumer?.state === "published")).toBe(true);
        expect(pages.some((reference) => reference.consumer?.state === "draft")).toBe(true);
        for (const reference of pages) {
            const context = `page:${snapshot.pages[1]!.id}:${snapshot.pages[1]!.path}/draft`;
            const draft = reference.location === context || reference.location.startsWith(`${context}/`);
            expect(reference.consumer).toMatchObject({
                revision: draft ? 4 : 3,
                state: draft ? "draft" : "published",
                path: snapshot.pages[draft ? 1 : 0]!.path,
            });
        }
    },
);

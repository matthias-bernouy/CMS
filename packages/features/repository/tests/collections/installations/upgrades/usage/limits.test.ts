import { expect, test } from "bun:test";
import { inventoryFromSnapshot } from "repository/collections/installations/upgrades/usage/inventory";
import { UsageCollector, USAGE_LIMITS } from "repository/collections/installations/upgrades/usage/analysis/collector";
import { graphSnapshot } from "./fixture";
import { InMemoryContentRepository } from "@bernouy/content";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import { siteUsageInventory } from "repository/collections/installations/upgrades/usage/inventory";

test("100001 identical contributor references consume one unique reference", async () => {
    const snapshot = await graphSnapshot(1);
    const reference = {
        type: "capability" as const,
        contractId: "ulvia/catalog",
        capabilityId: "list",
        location: "consumer:one",
        scope: "runtime" as const,
    };
    snapshot.extensionSnapshots.push({
        id: "consumer",
        revision: "1",
        complete: true,
        references: Array.from({ length: 100001 }, () => reference),
    });
    const inventory = inventoryFromSnapshot("site", snapshot, ["consumer"]);
    expect(inventory.complete).toBe(true);
    expect(inventory.references.filter((ref) => ref.location === "consumer:one")).toHaveLength(1);
});

test("absent optional consumer fields keep the same reference identity", () => {
    const collector = new UsageCollector();
    const reference = {
        type: "capability" as const,
        contractId: "ulvia/catalog",
        capabilityId: "list",
        location: "consumer:one",
        scope: "runtime" as const,
    };
    collector.add({ ...reference, versionRange: undefined });
    collector.add(reference);
    expect(collector.result().references).toHaveLength(1);
});

test("real unique-reference overflow is bounded, deterministic and explains partial Page counts", async () => {
    const snapshot = await graphSnapshot(1);
    snapshot.extensionSnapshots.push({
        id: "consumer",
        revision: "1",
        complete: true,
        references: Array.from({ length: USAGE_LIMITS.references + 1 }, (_, index) => ({
            type: "capability" as const,
            contractId: "ulvia/catalog",
            capabilityId: `read.node${index}`,
            scope: "runtime" as const,
            location: "consumer:one",
        })),
    });
    const inventory = inventoryFromSnapshot("site", snapshot, []);
    expect(inventory.complete).toBe(false);
    expect(inventory.references.length).toBeLessThanOrEqual(USAGE_LIMITS.references);
    expect(inventory.unknown).toContainEqual(expect.stringContaining("limit exceeded"));
    expect(inventory.unknown).toContainEqual(
        expect.stringContaining("Usage contributor: page:page-0:/demo-0/published"),
    );
    expect(inventory.unknown).toContainEqual(expect.stringContaining("Counts are partial"));
    expect(inventoryFromSnapshot("site", snapshot, []).digest).toBe(inventory.digest);
});

test("document, retained-byte and edge budgets refuse before allocating unbounded evidence", () => {
    const collector = new UsageCollector();
    expect(() => collector.document("x".repeat(USAGE_LIMITS.documentBytes / 2 + 1))).toThrow("document limit exceeded");
    const long = "x".repeat(3500);
    expect(() => {
        for (let index = 0; index < 10000; index++) {
            collector.add({
                type: "binding",
                scope: "runtime",
                contractId: "ulvia/catalog",
                bindingPath: `/${index}/${long}`,
                location: "consumer:one",
            });
        }
    }).toThrow("reference byte limit exceeded");
    expect(() => {
        for (let index = 0; index <= USAGE_LIMITS.edges; index++) {
            collector.edge();
        }
    }).toThrow("dependency edge limit exceeded");
});

test("oversized Page documents return incomplete evidence and never claim absence of uses", async () => {
    const snapshot = await graphSnapshot(1);
    snapshot.pages[0]!.content = "x".repeat(USAGE_LIMITS.documentBytes / 2 + 1);
    const inventory = inventoryFromSnapshot("site", snapshot, []);
    expect(inventory.complete).toBe(false);
    expect(inventory.unknown).toContainEqual(expect.stringContaining(String(USAGE_LIMITS.documentBytes)));
});

test("Page snapshot overflow stops pagination and remains incomplete across coherent reads", async () => {
    const repo = new InMemoryContentRepository();
    const collections = new CollectionStore(new MemoryCollectionStorage());
    await repo.insertPage("/large", "Large", "");
    const page = (await repo.getPage("/large"))!;
    let reads = 0;
    repo.scanPages = async () => {
        reads++;
        if (reads > 2) {
            throw new Error("Unbounded pagination");
        }
        return { pages: [{ ...page, content: "x".repeat(USAGE_LIMITS.scannedBytes / 2 + 1) }], nextCursor: page.id };
    };
    const inventory = await siteUsageInventory(repo, collections, "site", [], []);
    expect(reads).toBe(2);
    expect(inventory.complete).toBe(false);
    expect(inventory.unknown).toContainEqual(expect.stringContaining("Page snapshot limit exceeded"));
});

test("scan and node budgets also bound work that produces no new references", () => {
    const bytes = new UsageCollector();
    expect(() => {
        for (let index = 0; index < 33; index++) {
            bytes.document("x".repeat(USAGE_LIMITS.documentBytes / 2));
        }
    }).toThrow("scan limit exceeded");
    const documents = new UsageCollector();
    expect(() => {
        for (let index = 0; index <= USAGE_LIMITS.documents; index++) {
            documents.document("");
        }
    }).toThrow("scan limit exceeded");
    const blocs = new UsageCollector();
    expect(() => {
        for (let index = 0; index <= USAGE_LIMITS.blocs; index++) {
            blocs.bloc();
        }
    }).toThrow("Bloc expansion limit exceeded");
});

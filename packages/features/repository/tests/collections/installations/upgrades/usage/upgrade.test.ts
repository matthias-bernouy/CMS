import { expect, test } from "bun:test";
import { InMemoryContentRepository } from "@bernouy/content";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import { CollectionUpgradeService } from "repository/collections/installations/upgrades/runtime/CollectionUpgradeService";
import { MemorySiteUpgradeStorage } from "repository/site-upgrades/memory";
import { graphRelease, blocId } from "./fixture";

test.each(["declared", "markup"] as const)(
    "shared %s dependencies do not block another collection's upgrade or leak between sites",
    async (mode) => {
        const repo = new InMemoryContentRepository();
        const collections = new CollectionStore(new MemoryCollectionStorage());
        const graph = graphRelease(mode === "declared" ? 28 : 14);
        // Declared transitive dependencies suffice to trigger the old path explosion; markup stays small.
        const demo = await collections.importRelease({
            ...graph,
            blocs: graph.blocs.map((bloc) => ({
                ...bloc,
                requires: [],
                markup: mode === "declared" ? "<section></section>" : bloc.markup,
            })),
        });
        await collections.install("site-a", demo.digest, 0);
        const target = {
            ...graph,
            collectionId: "atlas.official/other",
            blocs: [],
            examples: [],
            exports: { blocs: [] },
        };
        const previous = await collections.importRelease(target);
        const next = await collections.importRelease({ ...target, version: "1.1.0" });
        await collections.install("site-a", previous.digest, 1);
        await collections.install("site-b", previous.digest, 0);
        for (let index = 0; index < 3; index++) {
            await repo.insertPage(`/demo-${index}`, "Demo", `<div cms-bloc="${blocId(0)}"></div>`);
        }
        const service = new CollectionUpgradeService(repo, collections, new MemorySiteUpgradeStorage(), {
            contributors: [],
            requiredConsumers: [],
            validateCapabilities: async () => [],
        });
        const before = await repo.getAllPages();
        const plan = await service.plan("site-a", [{ digest: next.digest }]);
        expect(plan.status).toBe("applicable");
        expect(plan.inventory.complete).toBe(true);
        expect((await service.apply("site-a", [{ digest: next.digest }], plan.planDigest)).status).toBe("completed");
        expect((await collections.readInstalled("site-a", target.collectionId))!.collection.release.version).toBe(
            "1.1.0",
        );
        expect((await collections.readInstalled("site-b", target.collectionId))!.collection.release.version).toBe(
            "1.0.0",
        );
        expect(await collections.revision("site-b")).toBe(1);
        expect(await repo.getAllPages()).toEqual(before);
        const foreign = await service.plan("site-b", [{ digest: next.digest }]);
        expect(foreign.status).not.toBe("applicable");
    },
);

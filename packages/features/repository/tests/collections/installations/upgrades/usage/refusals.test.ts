import { expect, test } from "bun:test";
import { InMemoryContentRepository } from "@bernouy/content";
import { installationsFeature } from "@bernouy/repository/features/installations";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import { CollectionUpgradeService } from "repository/collections/installations/upgrades/runtime/CollectionUpgradeService";
import { MemorySiteUpgradeStorage } from "repository/site-upgrades/memory";
import { context } from "../../../../providers/installations/feature/fixture";
import { mapInstallationError } from "repository/application/installations/capabilities/policy/mapError";
import { collectionDocument } from "../../../fixtures";

test.each(["incomplete", "blocked", "stale"] as const)(
    "%s plans refuse before installation, maintenance or Page writes",
    async (scenario) => {
        const repo = new InMemoryContentRepository();
        const collections = new CollectionStore(new MemoryCollectionStorage());
        const storage = new MemorySiteUpgradeStorage();
        const old = await collections.importRelease(collectionDocument());
        await collections.install(context.siteId, old.digest, 0);
        const next = await collections.importRelease({ ...collectionDocument(), version: "1.1.0" });
        const service = new CollectionUpgradeService(repo, collections, storage, {
            contributors: [],
            requiredConsumers: scenario === "incomplete" ? ["unavailable"] : [],
            validateCapabilities: async () =>
                scenario === "blocked"
                    ? [{ code: "invalid-capability", location: "consumer", message: "Blocked consumer" }]
                    : [],
        });
        const targets = [{ digest: next.digest }];
        const plan = await service.plan(context.siteId, targets);
        if (scenario === "stale") {
            await repo.insertPage("/new", "New", "");
        }
        const before = await repo.getAllPages();
        let writes = 0;
        const begin = storage.begin.bind(storage);
        storage.begin = async (...args) => {
            writes++;
            return begin(...args);
        };
        const failure = await service.apply(context.siteId, targets, plan.planDigest).then(
            () => {
                throw new Error("Expected refusal");
            },
            (error: unknown) => error,
        );
        const capability = installationsFeature.capabilities.find(({ id }) => id === "apply-collection-upgrade")!;
        expect(mapInstallationError(failure, capability)).toMatchObject({
            code: scenario === "stale" ? "REVISION_CONFLICT" : "INVALID_INPUT",
            ...(scenario === "stale" ? {} : { output: { message: expect.stringContaining(`plan is ${scenario}`) } }),
        });
        expect(writes).toBe(0);
        expect(await collections.revision(context.siteId)).toBe(1);
        expect(await storage.getActive(context.siteId)).toBeNull();
        expect(await repo.getAllPages()).toEqual(before);
    },
);

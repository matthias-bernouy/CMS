import { expect, test } from "bun:test";
import { InMemoryContentRepository } from "@bernouy/content";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import { CollectionUpgradeService } from "repository/collections/installations/upgrades/runtime/CollectionUpgradeService";
import { MemorySiteUpgradeStorage } from "repository/site-upgrades/memory";
import { collectionDocument } from "../../../fixtures";
import { installationsFeature } from "@bernouy/repository/features/installations";
import { executeCapability } from "@bernouy/ulvia-sdk/local";
import { context, services } from "../../../../providers/installations/feature/fixture";

async function fixture(requiredConsumers: string[] = []) {
    const repo = new InMemoryContentRepository();
    const collections = new CollectionStore(new MemoryCollectionStorage());
    const storage = new MemorySiteUpgradeStorage();
    const artifact = await collections.importRelease(collectionDocument());
    await collections.install(context.siteId, artifact.digest, 0);
    const service = new CollectionUpgradeService(repo, collections, storage, {
        contributors: [],
        requiredConsumers,
        validateCapabilities: async () => [],
    });
    const input = { collectionId: artifact.release.collectionId, expectedRevision: 1 };
    const call = (value: unknown = input, subjectId: string | undefined = "admin") =>
        executeCapability(installationsFeature, "uninstall-collection", {
            input: value,
            context: { ...context, subjectId },
            services: services({ collectionUpgrades: service }),
        });
    return { repo, collections, storage, service, artifact, input, call };
}
test("unused collection removal is revisioned, retryable and scoped to one instance", async () => {
    const f = await fixture();
    await f.collections.install("other-site", f.artifact.digest, 0);
    expect(await f.call()).toMatchObject({ status: "completed", revision: 2 });
    expect(await f.call()).toMatchObject({ status: "completed", revision: 2 });
    expect((await f.collections.snapshot(context.siteId)).collections).toEqual([]);
    expect((await f.collections.snapshot("other-site")).collections).toHaveLength(1);
    expect(await f.collections.getRelease(f.artifact.digest)).not.toBeNull();
});
test("a Page reference refuses with its location and leaves all business state unchanged", async () => {
    const f = await fixture();
    await f.repo.insertPage("/used", "Used", '<div cms-bloc="atlas-dofficial--atlas--panel"></div>');
    const pages = await f.repo.getAllPages();
    await expect(f.call()).rejects.toMatchObject({
        code: "IN_USE",
        output: {
            issues: expect.arrayContaining([
                expect.objectContaining({ code: "resource-used", location: expect.stringContaining("/used") }),
            ]),
        },
    });
    expect(await f.collections.revision(context.siteId)).toBe(1);
    expect(await f.repo.getAllPages()).toEqual(pages);
    expect(await f.storage.getActive(context.siteId)).toBeNull();
});
test("unknown consumers, foreign actors and invalid revisions cannot remove resources", async () => {
    const f = await fixture(["missing-consumer"]);
    await expect(f.call()).rejects.toMatchObject({ code: "IN_USE" });
    await expect(f.call(f.input, "")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.call({ ...f.input, expectedRevision: 0 })).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    await expect(f.call({ ...f.input, expectedRevision: -1 })).rejects.toThrow();
    expect(await f.collections.revision(context.siteId)).toBe(1);
});
test("an interrupted removal retains maintenance and resumes the same durable intent", async () => {
    const f = await fixture();
    const uninstall = f.collections.uninstall.bind(f.collections);
    f.collections.uninstall = async () => {
        throw new Error("Connection interrupted");
    };
    await expect(f.service.uninstall(context.siteId, f.input.collectionId, 1)).rejects.toThrow("interrupted");
    const active = await f.storage.getActive(context.siteId);
    expect(active?.status).toBe("applying");
    await expect(f.storage.withWrite(context.siteId, async () => {})).rejects.toMatchObject({ status: 423 });
    f.collections.uninstall = uninstall;
    expect((await f.service.resume(context.siteId, active!.id)).status).toBe("completed");
    expect(await f.storage.getActive(context.siteId)).toBeNull();
});

test("a cancelled preparation can retry at the same revision without rewriting its terminal receipt", async () => {
    const f = await fixture();
    const claim = f.storage.claimMaintenance.bind(f.storage);
    let cancelledId = "";
    f.storage.claimMaintenance = async (siteId, id) => {
        cancelledId = id;
        await f.repo.insertPage("/unrelated", "New Page", "<p>New content</p>");
        return claim(siteId, id);
    };
    await expect(f.service.uninstall(context.siteId, f.input.collectionId, 1)).rejects.toMatchObject({ status: 409 });
    expect(await f.collections.revision(context.siteId)).toBe(1);
    expect((await f.service.resume(context.siteId, cancelledId)).status).toBe("cancelled");
    f.storage.claimMaintenance = claim;
    const result = await f.service.uninstall(context.siteId, f.input.collectionId, 1);
    expect(result.status).toBe("completed");
    expect(result.id).not.toBe(cancelledId);
    expect(await f.service.uninstall(context.siteId, f.input.collectionId, 1)).toEqual(result);
    expect((await f.storage.get(context.siteId, cancelledId, "collection"))!.status).toBe("cancelled");
});

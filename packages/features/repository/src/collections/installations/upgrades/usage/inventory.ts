import type { CollectionRelease } from "../../../interfaces/CollectionRelease";
import type { UsageContributor, UsageInventory } from "./interfaces";
import type { ContentRepository } from "@bernouy/content";
import type { CollectionStore } from "../../core/CollectionStore";
import { collectionUsageInventory } from "./catalogue";
import { localBlocDocuments } from "./localDocuments";
import { readUsageSnapshot, usageDigest, type UsageSnapshot } from "./snapshot";
import { UsageCollector, UsageLimitExceeded } from "./analysis/collector";
import { usageGraph } from "./analysis/graph";
import { collectSiteValues } from "./analysis/values";
import { usageProvenance } from "./analysis/provenance";

export async function siteUsageInventory(
    repository: ContentRepository,
    collections: CollectionStore,
    siteId: string,
    contributors: readonly UsageContributor[],
    requiredConsumers: readonly string[],
): Promise<UsageInventory> {
    const before = await readUsageSnapshot(repository, collections, siteId, contributors);
    const inventory = inventoryFromSnapshot(siteId, before, requiredConsumers);
    const after = await readUsageSnapshot(repository, collections, siteId, contributors);
    if (before.digest !== after.digest) {
        const unknown = [...inventory.unknown, "Site changed while collecting usage; retry the analysis"];
        return { ...inventory, complete: false, unknown, digest: usageDigest({ ...inventory, unknown }) };
    }
    return inventory;
}

export function inventoryFromSnapshot(
    siteId: string,
    snapshot: UsageSnapshot,
    requiredConsumers: readonly string[],
    fallbackReleases: readonly CollectionRelease[] = [],
): UsageInventory {
    const releases = snapshot.installed.collections.map(({ release }) => release);
    const referenceReleases = [...releases, ...fallbackReleases];
    const collector = new UsageCollector(usageProvenance(snapshot));
    for (const issue of snapshot.scanIssues ?? []) {
        collector.unknown(issue);
    }
    try {
        collectionUsageInventory(releases, collector);
        const walk = usageGraph(snapshot, referenceReleases, collector);
        for (const page of snapshot.pages) {
            const location = `page:${page.id}:${page.path}/${page.visible ? "published" : "draft"}`;
            walk({ "": page.content }, location);
            const entity = page.indexing?.entity;
            if (entity) {
                for (const capabilityId of [entity.resolve.capabilityId, entity.discover?.capabilityId]) {
                    if (capabilityId) {
                        collector.add(
                            {
                                type: "capability",
                                contractId: entity.contractId,
                                capabilityId,
                                scope: "runtime",
                                location: `${location}/indexing`,
                            },
                            location,
                        );
                    }
                }
            }
        }
        for (const record of snapshot.records.filter(({ contributionId }) => !contributionId)) {
            for (const [name, html] of Object.entries(localBlocDocuments(record))) {
                walk({ "": html }, `local-bloc:${record.tag}/${name}`);
            }
        }
        collectSiteValues(snapshot, referenceReleases, collector);
        for (const required of requiredConsumers) {
            if (!snapshot.extensionSnapshots.some(({ id }) => id === required)) {
                collector.unknown(`Missing authoritative consumer inventory: ${required}`);
            }
        }
        for (const extension of snapshot.extensionSnapshots) {
            for (const reference of extension.references) {
                collector.add(reference);
            }
            for (const reason of extension.unknown ?? []) {
                collector.unknown(reason);
            }
            if (!extension.complete) {
                collector.unknown(`Consumer ${extension.id} inventory is incomplete`);
            }
        }
    } catch (error) {
        if (!(error instanceof UsageLimitExceeded)) {
            throw error;
        }
        collector.unknown(error.message);
    }
    const { references, unknown } = collector.result();
    const result = { siteId, complete: !unknown.length, references, unknown, revisions: snapshot.revisions };
    return { ...result, digest: usageDigest(result) };
}

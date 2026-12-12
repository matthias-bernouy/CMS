import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { ContentRepository } from "@bernouy/content";
import type { CollectionStore } from "../../core/CollectionStore";
import { collectionPageBatches } from "./pageScan";
import type { UsageContributor } from "./interfaces";
import { USAGE_LIMITS } from "./analysis/collector";

export function usageDigest(value: unknown): string {
    return `sha256:${createHash("sha256")
        .update(canonicalizeIJson(JSON.parse(JSON.stringify(value))))
        .digest("hex")}`;
}

export async function readUsageSnapshot(
    repository: ContentRepository,
    collections: CollectionStore,
    siteId: string,
    contributors: readonly UsageContributor[],
) {
    if (new Set(contributors.map(({ id }) => id)).size !== contributors.length) {
        throw new TypeError("Usage contributor IDs must be unique");
    }
    const [installed, system, records, extensionSnapshots] = await Promise.all([
        collections.snapshot(siteId),
        repository.getSystem(),
        repository.getBlocRecords(),
        Promise.all(
            contributors.map(async (contributor) => {
                try {
                    return { id: contributor.id, ...(await contributor.snapshot(siteId)) };
                } catch {
                    return {
                        id: contributor.id,
                        revision: "unavailable",
                        complete: false,
                        references: [],
                        unknown: [`Consumer ${contributor.id} could not be analysed`],
                    };
                }
            }),
        ),
    ]);
    const pages = [];
    const scanIssues: string[] = [];
    let bytes = 0;
    scan: for await (const batch of collectionPageBatches(repository)) {
        for (const page of batch) {
            if (pages.length >= USAGE_LIMITS.documents || bytes + page.content.length * 2 > USAGE_LIMITS.scannedBytes) {
                scanIssues.push(
                    `Usage Page snapshot limit exceeded (${USAGE_LIMITS.documents} Pages; ${USAGE_LIMITS.scannedBytes} UTF-16 content bytes)`,
                );
                break scan;
            }
            bytes += page.content.length * 2;
            pages.push(page);
        }
    }
    const revisions = {
        collections: String(installed.revision),
        pages: usageDigest({ pages, scanIssues }),
        blocs: usageDigest(records),
        system: usageDigest(system),
        ...Object.fromEntries(extensionSnapshots.map((snapshot) => [`consumer:${snapshot.id}`, usageDigest(snapshot)])),
    };
    return {
        installed,
        system,
        records,
        pages,
        extensionSnapshots,
        revisions,
        scanIssues,
        digest: usageDigest(revisions),
    };
}
export type UsageSnapshot = Awaited<ReturnType<typeof readUsageSnapshot>>;

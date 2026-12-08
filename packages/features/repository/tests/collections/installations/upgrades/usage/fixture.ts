import { InMemoryContentRepository } from "@bernouy/content";
import { parseCollectionRelease } from "repository/collections/core/parsing/parseCollectionRelease";
import type { UsageSnapshot } from "repository/collections/installations/upgrades/usage/snapshot";
import { collectionDocument } from "../../../fixtures";

export const blocId = (index: number) => `atlas-dofficial--atlas--node-${index}`;

export function graphRelease(size: number) {
    const base = parseCollectionRelease(collectionDocument());
    const { examples: _examples, defaultExample: _defaultExample, ...component } = base.blocs[0]!;
    return parseCollectionRelease({
        ...base,
        examples: [],
        exports: { blocs: [blocId(0)] },
        blocs: Array.from({ length: size }, (_, index) => {
            const uses = [index + 1, index + 2].filter((next) => next < size).map(blocId);
            return {
                ...component,
                id: blocId(index),
                catalogue: "hidden",
                uses,
                slots: {},
                requires: [{ contractId: "ulvia/catalog", capabilityId: `read.node${index}`, versionRange: "^1.0.0" }],
                markup: `<section>${uses.map((id) => `<div cms-bloc="${id}"></div>`).join("")}</section>`,
            };
        }),
    });
}

export async function graphSnapshot(size = 14, pages = 1): Promise<UsageSnapshot> {
    const release = graphRelease(size);
    return {
        installed: {
            revision: 1,
            collections: [
                {
                    collectionId: release.collectionId,
                    release,
                    digest: `sha256:${"0".repeat(64)}`,
                    configuration: {},
                    textOverrides: {},
                },
            ],
        },
        system: await new InMemoryContentRepository().getSystem(),
        records: [],
        pages: Array.from({ length: pages }, (_, index) => ({
            id: `page-${index}`,
            path: `/demo-${index}`,
            visible: index % 2 === 0,
            content: `<div cms-bloc="${blocId(0)}"></div>`,
        })) as UsageSnapshot["pages"],
        extensionSnapshots: [],
        scanIssues: [],
        revisions: { collections: "1" },
        digest: `sha256:${"1".repeat(64)}`,
    };
}

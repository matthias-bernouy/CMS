import { expect, test } from "bun:test";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { verifySourceReferences } from "@bernouy/ulvia-sources/execution";
import { sourceFixture } from "../fixture";
import { sourceGraphFixture } from "../graphFixture";

test("withdrawn ancestors verify exact lineage without witnessing a new dependency", async () => {
    const graph = await sourceGraphFixture();
    const base = graph.sources[0]!;
    const consumer = await admitSourceRelease(
        {
            ...(await sourceFixture("example/consumer")),
            requires: [
                {
                    sourceId: base.release.sourceId,
                    versionRange: "^1.0.0",
                    capabilityId: "notes.base",
                    optional: false,
                },
            ],
        },
        graph.reader,
    );
    const inventory = [...graph.sources, consumer];
    await expect(verifySourceReferences(consumer, inventory, [graph.leaf])).rejects.toThrow("unavailable");
    await verifySourceReferences(consumer, inventory, [base]);
    const inherited = await admitSourceRelease(
        {
            ...consumer.release,
            requires: [{ ...consumer.release.requires[0]!, sourceId: graph.leaf.release.sourceId }],
        },
        graph.reader,
    );
    await verifySourceReferences(
        inherited,
        [...inventory, inherited].filter((source) => source !== consumer),
        [graph.leaf],
    );
    await expect(verifySourceReferences(consumer, [consumer], [base])).rejects.toThrow("absent");
});

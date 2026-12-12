import { expect, test } from "bun:test";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { InMemorySourceCatalogue } from "repository/repository/sources/releases/memory";
import { sourcePreparationEvidence } from "repository/repository/authoring/resources/dependencies/requirements";
import type { CollectionPublisher } from "repository/repository/authoring/CollectionAuthoring";
import type { SourceCatalogue } from "repository/repository/sources/releases/interfaces";
import { sourceGraphFixture } from "../../../../../platform/sources/tests/graphFixture";
import { sourceFixture } from "../../../../../platform/sources/tests/fixture";

test("disconnected preparation uses admitted local Sources and never turns a withdrawn ancestor into a witness", async () => {
    const graph = await sourceGraphFixture();
    const base = graph.sources[0]!;
    const local: SourceCatalogue = new InMemorySourceCatalogue();
    for (const source of graph.sources) {
        await local.publish(source);
    }
    let remoteReads = 0;
    let withdrawn = true;
    local.isAvailable = async (id) => !withdrawn || id !== base.release.sourceId;
    const publisher = {
        repositoryUrl: "https://repository.example.com",
        connectionStatus: async () => ({ configured: false }),
        request: async () => {
            remoteReads++;
            throw new Error("Unexpected network read");
        },
    } as unknown as CollectionPublisher;
    const source = await admitSourceRelease(
        {
            ...(await sourceFixture("example/consumer")),
            extends: { sourceId: base.release.sourceId, version: base.release.version, digest: base.digest },
            requires: [
                {
                    sourceId: base.release.sourceId,
                    capabilityId: "notes.base",
                    versionRange: "^1.0.0",
                    optional: false,
                },
            ],
        },
        local,
    );
    await expect(sourcePreparationEvidence(local, publisher).verify(source)).rejects.toThrow("unavailable");
    withdrawn = false;
    await sourcePreparationEvidence(local, publisher).verify(source);
    withdrawn = true;
    const inherited = await admitSourceRelease(
        {
            ...source.release,
            requires: [
                {
                    ...source.release.requires[0]!,
                    sourceId: graph.leaf.release.sourceId,
                },
            ],
        },
        local,
    );
    await sourcePreparationEvidence(local, publisher).verify(inherited);
    expect(await local.get(source.release.sourceId, source.release.version)).toBeNull();
    expect(remoteReads).toBe(0);
});

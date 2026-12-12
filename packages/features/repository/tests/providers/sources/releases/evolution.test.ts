import { expect, test } from "bun:test";
import { InMemorySourceCatalogue, planSourcePublications } from "@bernouy/repository/sources";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { sourceFixture } from "./fixture";

test("one Source batch cannot bypass stable capability identities or version evolution", async () => {
    const first = await sourceFixture();
    const breaking = await admitSourceRelease(
        {
            ...first.release,
            version: "2.0.0",
            capabilities: first.release.capabilities.map((capability) => ({
                ...capability,
                output: { type: "string", maxLength: 32 },
            })),
        },
        { get: async () => null },
        first.documentationAssets,
    );
    for (const batch of [
        [first, breaking],
        [breaking, first],
    ]) {
        const catalogue = new InMemorySourceCatalogue();
        await expect(planSourcePublications(catalogue, batch)).rejects.toThrow();
        expect(await catalogue.page({ limit: 1 })).toEqual({ items: [] });
    }
    const catalogue = new InMemorySourceCatalogue();
    await catalogue.publish(first);
    await expect(catalogue.publish(breaking)).rejects.toThrow();
    expect((await catalogue.page({ limit: 10 })).items.map((source) => source.digest)).toEqual([first.digest]);
});

test("Source batches order SemVer before checking evolution even when dependencies visit a later version", async () => {
    const low = await sourceFixture("example/notes", { version: "1.2.0" });
    const high = await sourceFixture("example/notes", { version: "1.10.0" });
    const dependant = await sourceFixture("example/consumer", {
        requires: [
            { sourceId: "example/notes", versionRange: "^1.10.0", capabilityId: "notes.available", optional: false },
        ],
    });
    for (const batch of [
        [high, low],
        [low, high],
        [dependant, high, low],
    ]) {
        const catalogue = new InMemorySourceCatalogue();
        const planned = await planSourcePublications(catalogue, batch);
        expect(
            planned.filter(({ release }) => release.sourceId === "example/notes").map(({ release }) => release.version),
        ).toEqual(["1.2.0", "1.10.0"]);
        expect((await catalogue.page({ limit: 10 })).items).toEqual([]);
    }
});

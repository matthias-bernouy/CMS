import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { InMemoryReleaseCatalogue } from "repository/exports/contracts/catalogue";
import { prepareRemoteCollection } from "repository/repository/authoring/preparations/prepare";
import { readPreparation } from "repository/repository/authoring/preparations/record";
import { verifyCollectionPublicationEvolution } from "repository/collections/core/admission/evolution";
import { parseCollectionRelease } from "repository/collections/core/parsing/parseCollectionRelease";
import { videoSource, heroId } from "./videoFixture";

test("hiding an authored Bloc does not silently remove wildcard exports or prevent a patch publication", async () => {
    const root = await mkdtemp("/tmp/ulvia-hidden-exports-");
    try {
        const options = {
            root: join(root, "preparations"),
            contracts: new InMemoryReleaseCatalogue(),
            readAsset: async () => {
                throw new Error("Unexpected asset lookup");
            },
        };
        const published = async () => ({
            state: "complete" as const,
            repositoryId: "repository",
            origin: "https://repository.test",
        });
        const before = await prepareRemoteCollection(options, videoSource(), published);
        const source = JSON.parse(videoSource()) as { files: { path: string; content: string }[] };
        const identity = source.files.find(({ path }) => path === "definition.json")!;
        identity.content = JSON.stringify({ ...JSON.parse(identity.content), version: "1.0.1" });
        const definition = source.files.find(({ path }) => path === `blocs/${heroId}/definition.json`)!;
        definition.content = JSON.stringify({ ...JSON.parse(definition.content), catalogue: "hidden" });
        const after = await prepareRemoteCollection(options, JSON.stringify(source), published);
        const previous = parseCollectionRelease(
            JSON.parse(
                (await readPreparation(options.root, before.preparationId, before.digest)).prepared.canonicalJson,
            ),
        );
        const next = parseCollectionRelease(
            JSON.parse((await readPreparation(options.root, after.preparationId, after.digest)).prepared.canonicalJson),
        );
        expect(previous.exports!.blocs).toEqual([heroId]);
        expect(next.exports).toEqual(previous.exports);
        expect(next.blocs[0]!.catalogue).toBe("hidden");
        await expect(verifyCollectionPublicationEvolution(previous, next)).resolves.toBeUndefined();
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

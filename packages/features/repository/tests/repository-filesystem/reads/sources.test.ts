import { expect, spyOn, test } from "bun:test";
import { LocalSourceReleases } from "repository/repository/sources/releases/filesystem";
import { LocalArtifactFiles } from "repository/repository/filesystem/artifacts/files";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { sourceGraphFixture } from "../../../../../platform/sources/tests/graphFixture";
import { sourceFixture } from "../../../../../platform/sources/tests/fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { admitCollectionRelease } from "repository/collections/core/admission/admitCollectionRelease";
import { FilesystemCollectionRepository } from "repository/repository/filesystem/artifacts/collectionSource";
import { FilesystemProviderRepository } from "repository/repository/filesystem/artifacts/providerSource";
import { FilesystemRepositoryCatalogueIndex } from "repository/repository/filesystem/catalogueIndex";
import { LocalCollectionRepository } from "repository/repository/filesystem/artifacts/collections";
import { collectionDocument } from "../../collections/fixtures";

test("local source ports verify exact references and return independent collection metadata", async () => {
    const root = await mkdtemp(join(tmpdir(), "local-sources-"));
    try {
        const artifact = await admitCollectionRelease(collectionDocument());
        await new LocalCollectionRepository(root).store(artifact);
        const index = new FilesystemRepositoryCatalogueIndex(root);
        const collections = new FilesystemCollectionRepository("bundled", root, index);
        const [reference] = await collections.list();
        expect(reference?.repositoryId).toBe("bundled");
        const first = (await collections.getMetadata(reference!)) as Record<string, unknown>;
        first.name = "changed";
        expect(((await collections.getMetadata(reference!)) as Record<string, unknown>).name).toBe(
            artifact.release.name,
        );
        expect((await collections.get(reference!)).release).toEqual(artifact.release);
        await expect(collections.get({ ...reference!, digest: `sha256:${"0".repeat(64)}` })).rejects.toThrow(
            "digest mismatch",
        );
        await expect(collections.getMetadata({ ...reference!, publisherId: "../escape" })).rejects.toThrow("reference");
        const providers = new FilesystemProviderRepository("bundled", root, index);
        expect(await providers.list("contract")).toEqual([]);
        await expect(
            providers.get({
                kind: "contract",
                publisherId: "../escape",
                id: "sample",
                version: "1.0.0",
                digest: artifact.digest,
            }),
        ).rejects.toThrow("reference");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("one Source page reads shared ancestors once and retains exact admissions", async () => {
    const root = await mkdtemp("/tmp/native-source-page-");
    let reads: ReturnType<typeof spyOn> | undefined;
    try {
        const graph = await sourceGraphFixture();
        const catalogue = new LocalSourceReleases(root);
        for (const source of graph.sources) {
            await catalogue.publish(source);
        }
        reads = spyOn(LocalArtifactFiles.prototype, "get");
        const page = await catalogue.page({ limit: 100 });
        expect(page.items).toHaveLength(3);
        expect(reads.mock.calls.length).toBe(3);
        expect(page.items.find(({ release }) => release.sourceId === graph.leaf.release.sourceId)?.digest).toBe(
            graph.leaf.digest,
        );
    } finally {
        reads?.mockRestore();
        await rm(root, { recursive: true, force: true });
    }
});

test("a Source page refuses beyond 32 MiB before hydrating the remaining inventory", async () => {
    const root = await mkdtemp("/tmp/native-source-page-budget-");
    let reads: ReturnType<typeof spyOn> | undefined;
    try {
        const input = await sourceFixture();
        const large = {
            ...input,
            capabilities: input.capabilities.map((cap) => ({
                ...cap,
                output: {
                    type: "string",
                    maxLength: 4096,
                    enum: Array.from({ length: 128 }, (_, index) => `${index}${"x".repeat(4090)}`),
                },
            })),
        };
        const files = new LocalArtifactFiles(root);
        for (let index = 0; index < 70; index++) {
            const source = await admitSourceRelease({ ...large, version: `1.0.${index}` }, { get: async () => null });
            await files.store(
                "sources",
                source.release.publisherId,
                source.release.sourceId,
                source.release.version,
                source.canonicalJson,
            );
        }
        reads = spyOn(LocalArtifactFiles.prototype, "get");
        await expect(new LocalSourceReleases(root).page({ limit: 100 })).rejects.toThrow("32 MiB");
        expect(reads.mock.calls.length).toBeLessThan(70);
    } finally {
        reads?.mockRestore();
        await rm(root, { recursive: true, force: true });
    }
}, 20_000);

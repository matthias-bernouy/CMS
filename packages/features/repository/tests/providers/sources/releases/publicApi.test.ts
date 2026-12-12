import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { LocalArtifactFiles } from "repository/repository/filesystem/artifacts/files";
import { FilesystemRepositoryCatalogueIndex } from "repository/repository/filesystem/catalogueIndex";
import { RemoteRepositoryClient } from "repository/repository/publication/client";
import { ownerFixture } from "../../../repository-http/publicationFixtures";
import { sourceFixture } from "./fixture";

test("native Repository publication, discovery and snapshots ignore archived artifacts and refuse old public kinds", async () => {
    const root = await mkdtemp("/tmp/source-only-repository-");
    const { application, credential, owner } = await ownerFixture(root, "example");
    try {
        const source = await sourceFixture();
        const client = new RemoteRepositoryClient(credential.origin, credential, {
            request: (url, init) => application.handle(new Request(url, init)),
        });
        expect(
            await client.push({
                kind: "source",
                canonicalJson: source.canonicalJson,
                assets: [...source.documentationAssets!, ...source.fixtureAssets!],
            }),
        ).toMatchObject({ digest: source.digest });
        const files = new LocalArtifactFiles(root);
        for (const kind of ["contracts", "providers"] as const) {
            await files.store(kind, "example", "example/notes", "1.0.0", "invalid archived metadata");
        }
        const index = new FilesystemRepositoryCatalogueIndex(root);
        await index.refresh();
        expect(await index.list("sources")).toHaveLength(1);
        const catalogue = await application.service.reads.catalogue({ kind: "source", limit: 1 });
        expect(catalogue.releases.map(({ kind, id }) => [kind, id])).toEqual([["source", "example/notes"]]);
        const discovery = await application.service.reads.search({ query: "notes", sourceId: "example/notes" });
        expect(discovery.results.map(({ reference }) => reference.kind)).toEqual(["source"]);
        expect(discovery.results[0]!.sourceIds).toEqual(["example/notes"]);
        const input = {
            kind: "source" as const,
            namespace: "example",
            namespaceRevision: 1,
            id: "example/notes",
            version: "1.0.0",
        };
        const snapshot = {
            releaseDigest: source.digest,
            sourceJson: JSON.stringify({
                files: [{ path: "definition.json", content: source.canonicalJson }],
            }),
        };
        await application.service.sources.putArtifact({ ...input, ...snapshot }, owner.accountId);
        expect(await application.service.sources.getArtifact(input, owner.accountId)).toEqual(snapshot);
        for (const kind of ["contract", "provider-manifest"] as const) {
            await expect(application.service.reads.catalogue({ kind, limit: 1 } as never)).rejects.toMatchObject({
                code: "REJECTED",
            });
            await expect(
                application.service.sources.getArtifact({ ...input, kind } as never, owner.accountId),
            ).rejects.toMatchObject({ code: "REJECTED" });
            await expect(
                application.service.sources.putArtifact({ ...input, kind, ...snapshot } as never, owner.accountId),
            ).rejects.toMatchObject({ code: "REJECTED" });
            await expect(
                client.pull({ kind, publisherId: "example", id: "example/notes", version: "1.0.0" } as never),
            ).rejects.toThrow();
        }
        expect(await application.service.sources.getArtifact(input, owner.accountId)).toEqual(snapshot);
        expect((await application.service.reads.catalogue({ kind: "source", limit: 1 })).releases[0]?.digest).toBe(
            source.digest,
        );
    } finally {
        await application.close();
        await rm(root, { recursive: true, force: true });
    }
});

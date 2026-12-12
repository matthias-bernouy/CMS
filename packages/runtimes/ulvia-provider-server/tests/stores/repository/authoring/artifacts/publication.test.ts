import { expect, test } from "bun:test";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { artifactFixture, capabilitySourceSnapshot, dependentSourceSnapshot, sourceId } from "./fixtures";

test("Source docs and connection policy publish with retained sources without installing dependencies", async () => {
    const f = await artifactFixture();
    try {
        const contract = await f.artifacts.prepareArtifact("source", capabilitySourceSnapshot());
        expect(await f.artifacts.artifactSources("source", "community", sourceId, "1.0.0")).toBeNull();
        expect(await f.application.service.reads.catalogue({ kind: "source", limit: 10 })).toMatchObject({
            releases: [],
        });
        expect(await f.artifacts.publishArtifact("source", contract.preparationId, contract.digest)).toMatchObject({
            kind: "source" as const,
            added: true,
            sourceId,
        });
        const saved = await f.artifacts.artifactSources("source", "community", sourceId, "1.0.0");
        expect(saved?.releaseDigest).toBe(contract.digest);
        expect(JSON.parse(saved!.sourceJson).files).toContainEqual({
            path: "docs/overview.md",
            content: "# Notes\n\nRead notes from the provider.\n",
        });
        const remote = new RemoteRepositoryClient(f.base);
        const pulled = await remote.pull({
            kind: "source" as const,
            publisherId: "community",
            id: sourceId,
            version: "1.0.0",
        });
        expect(pulled.expectedDigest).toBe(contract.digest);
        expect(await new Response(pulled.assets.find((a) => a.id === "docs/overview.md")!.bytes).text()).toContain(
            "# Notes",
        );
        expect(await f.contracts.get(sourceId, "1.0.0")).toBeNull();
        const manifestSource = JSON.parse(dependentSourceSnapshot(contract.digest));
        const manifestDefinition = JSON.parse(manifestSource.files[0].content);
        manifestDefinition.name = "Dependent notes";
        manifestSource.files[0].content = JSON.stringify(manifestDefinition);
        const manifest = await f.artifacts.prepareArtifact("source", JSON.stringify(manifestSource));
        expect(await f.artifacts.publishArtifact("source", manifest.preparationId, manifest.digest)).toMatchObject({
            kind: "source",
            added: true,
            sourceId: "community/dependent-notes",
        });
        expect(
            (await f.artifacts.artifactSources("source", "community", "community/dependent-notes", "1.0.0"))
                ?.releaseDigest,
        ).toBe(manifest.digest);
        expect(await f.contracts.get(sourceId, "1.0.0")).toBeNull();
        expect(await f.artifacts.publishArtifact("source", contract.preparationId, contract.digest)).toMatchObject({
            added: false,
        });
    } finally {
        await f.close();
    }
});

test("private artifact sources reject other accounts and namespace/resource mismatches without writes", async () => {
    const f = await artifactFixture();
    try {
        const prepared = await f.artifacts.prepareArtifact("source", capabilitySourceSnapshot());
        await f.artifacts.publishArtifact("source", prepared.preparationId, prepared.digest);
        const input = {
            kind: "source" as const,
            namespace: "community",
            namespaceRevision: 1,
            id: sourceId,
            version: "1.0.0",
        };
        await expect(f.application.service.sources.getArtifact(input, undefined)).rejects.toThrow("authenticated");
        const other = await f.application.account("other-owner");
        for (const call of [
            () => f.application.service.sources.getArtifact(input, other.accountId),
            () =>
                f.application.service.sources.putArtifact(
                    { ...input, sourceJson: "malicious", releaseDigest: prepared.digest },
                    other.accountId,
                ),
        ]) {
            await expect(call()).rejects.toThrow();
        }
        await expect(
            f.application.service.sources.getArtifact({ ...input, id: "foreign/notes" }, f.account.accountId),
        ).rejects.toThrow("Invalid source coordinate");
        await expect(
            f.application.service.sources.putArtifact(
                { ...input, releaseDigest: `sha256:${"0".repeat(64)}`, sourceJson: "changed" },
                f.account.accountId,
            ),
        ).rejects.toThrow();
        expect((await f.artifacts.artifactSources("source", "community", sourceId, "1.0.0"))?.releaseDigest).toBe(
            prepared.digest,
        );
    } finally {
        await f.close();
    }
});

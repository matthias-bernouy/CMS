import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { RepositoryDiscovery } from "@bernouy/repository/repository/search";
import { HttpRepositoryDiscovery } from "@bernouy/repository/repository/search/http";
import { HttpProviderRepository } from "@bernouy/repository/providers/http";
import { ownerFixture } from "../../../repository-http/publicationFixtures";
import { sourceGraphFixture } from "../../../../../../platform/sources/tests/graphFixture";

test("remote pull, discovery and execution inventory verify a Source with two inherited ancestors", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-graph-transfer-"));
    const { application, credential } = await ownerFixture(root, "example");
    try {
        const request = (url: URL, init: RequestInit) => application.handle(new Request(url, init));
        const client = new RemoteRepositoryClient("https://repository.example", credential, { request });
        const { sources, leaf } = await sourceGraphFixture();
        for (const source of sources) {
            await client.push({ kind: "source", canonicalJson: source.canonicalJson, assets: [] });
        }
        const coordinate = {
            kind: "source" as const,
            publisherId: "example",
            id: leaf.release.sourceId,
            version: leaf.release.version,
        };
        const pulled = await client.pull(coordinate);
        expect(pulled.canonicalJson).toBe(leaf.canonicalJson);
        expect(pulled.expectedDigest).toBe(leaf.digest);
        const discovery = new RepositoryDiscovery([
            new HttpRepositoryDiscovery("remote", "https://repository.example", { request }),
        ]);
        const result = await discovery.get({
            repositoryId: "remote",
            reference: { ...coordinate, digest: leaf.digest },
        });
        expect(JSON.parse(result.content).sourceId).toBe(leaf.release.sourceId);
        const provider = new HttpProviderRepository("remote", "https://repository.example", { request });
        const entries = await provider.list("contract");
        expect(entries.map(({ id }) => id).sort()).toEqual(sources.map(({ release }) => release.sourceId).sort());
        const entry = entries.find(({ id }) => id === leaf.release.sourceId)!;
        expect(JSON.parse(new TextDecoder().decode(await provider.get(entry))).extends.contractId).toBe(
            "example/middle",
        );
    } finally {
        await application.close();
        await rm(root, { recursive: true, force: true });
    }
});

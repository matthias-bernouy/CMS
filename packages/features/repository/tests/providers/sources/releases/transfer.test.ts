import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { HttpProviderRepository } from "@bernouy/repository/providers/http";
import { importProviderManifest } from "@bernouy/repository/providers/sources";
import { InMemoryProviderManifestCatalogue } from "@bernouy/repository/providers/catalogue";
import { InMemorySourceCatalogue } from "@bernouy/repository/sources";
import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { parseProviderManifestJson } from "@bernouy/ulvia-sources/execution";
import { ownerFixture } from "../../../repository-http/publicationFixtures";
import { sourceFixture } from "./fixture";

test("the authenticated Registry transfers, discovers and imports one Source without separate contract/provider publications", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-transfer-"));
    const { application, credential } = await ownerFixture(root, "example");
    const request = (url: URL, init: RequestInit) => application.handle(new Request(url, init));
    try {
        const client = new RemoteRepositoryClient("https://repository.example", credential, { request });
        const source = await sourceFixture();
        const envelope = {
            kind: "source" as const,
            canonicalJson: source.canonicalJson,
            assets: [...(source.documentationAssets ?? []), ...(source.fixtureAssets ?? [])],
        };
        expect(await client.push(envelope)).toMatchObject({ added: true, digest: source.digest });
        expect(await client.push(envelope)).toMatchObject({ added: false, digest: source.digest });
        const remote = await client.pull({
            kind: "source",
            publisherId: "example",
            id: "example/notes",
            version: "1.0.0",
        });
        expect(remote.canonicalJson).toBe(source.canonicalJson);
        expect(remote.assets).toHaveLength(1);
        await expect(application.index.list("contracts" as never)).rejects.toThrow("Unsupported");
        await expect(application.index.list("providers" as never)).rejects.toThrow("Unsupported");
        expect(await application.index.list("sources")).toHaveLength(1);
        const repository = new HttpProviderRepository("remote", "https://repository.example", { request });
        const providers = await repository.list("provider-manifest");
        const apis = await repository.list("contract");
        expect(providers).toHaveLength(1);
        expect(apis).toHaveLength(1);
        const bytes = await repository.get(providers[0]!);
        const projection = parseProviderManifestJson(bytes);
        expect(projection.source?.digest).toBe(source.digest);
        expect(new TextDecoder().decode(await repository.getAsset(apis[0]!, "docs/overview.md", 128 * 1024))).toContain(
            "# Notes",
        );
        const target = new InMemorySourceCatalogue();
        const apiCatalogue = new SourceApiCatalogue(target);
        const manifests = new InMemoryProviderManifestCatalogue(apiCatalogue);
        await importProviderManifest(bytes, [repository], apiCatalogue, manifests, target);
        expect((await target.get("example/notes", "1.0.0"))?.digest).toBe(source.digest);
        expect((await apiCatalogue.get("example/notes", "1.0.0"))?.admission.digest).toBe(apis[0]!.digest);
        const revision = await target.revision();
        const tampered = JSON.stringify({ ...projection, endpoint: { allowedOrigins: ["https://evil.example.com"] } });
        await expect(importProviderManifest(tampered, [repository], apiCatalogue, manifests, target)).rejects.toThrow();
        expect(await target.revision()).toBe(revision);
        await expect(
            client.push({ ...envelope, canonicalJson: (await sourceFixture("other/notes")).canonicalJson }),
        ).rejects.toThrow("outside the configured namespace");
        const missingDependency = await sourceFixture("example/dependent", {
            requires: [
                {
                    sourceId: "example/missing",
                    capabilityId: "notes.available",
                    versionRange: "^1.0.0",
                    optional: false,
                },
            ],
        });
        await expect(
            client.push({ ...envelope, canonicalJson: missingDependency.canonicalJson }),
        ).rejects.toMatchObject({ code: "REJECTED" });
        expect(await application.index.list("sources")).toHaveLength(1);
        expect((await target.get("example/notes", "1.0.0"))?.digest).toBe(source.digest);
        await client.yank(
            { kind: "source", publisherId: "example", id: "example/notes", version: "1.0.0" },
            "Withdraw test release",
        );
        expect(await repository.list("provider-manifest")).toEqual([]);
        expect(
            (await client.pull({ kind: "source", publisherId: "example", id: "example/notes", version: "1.0.0" }))
                .expectedDigest,
        ).toBe(source.digest);
    } finally {
        await application.close();
        await rm(root, { recursive: true, force: true });
    }
}, 30_000);

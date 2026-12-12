import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { admitSourceRelease, admitSourceReleaseJson } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { HttpProviderRepository } from "@bernouy/repository/providers/http";
import { LocalSourceReleases } from "repository/repository/sources/releases/filesystem";
import { RemoteRepositoryClient } from "repository/repository/publication/client";
import { loadDocumentedContract } from "repository/providers/sources/documentation/load";
import { ownerFixture } from "../../repository-http/publicationFixtures";
import { documented } from "./fixtures";

test("account-authorized publication, immutable HTTP reads, pull and Provider import preserve documentation bytes", async () => {
    const root = await mkdtemp(join(tmpdir(), "contract-documentation-"));
    const f = await documented("# Send a message\n\nExact published bytes.\n", {
        publisherId: "publisher",
        contractId: "publisher/communication.email",
    });
    const { contractId: sourceId, kind: _kind, protocol: _protocol, ...fields } = f.admission.release;
    const native = await admitSourceRelease(
        {
            ...fields,
            sourceId,
            kind: "source",
            protocol: "ulvia-source/v1",
            hostname: "journey.invalid",
            requires: [],
            publishedAt: "2026-12-12T00:00:00Z",
        },
        { get: async () => null },
        [{ id: "docs/guides/send.md", bytes: f.bytes }],
    );
    const { application, credential } = await ownerFixture(root);
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: application.handle });
    try {
        const client = new RemoteRepositoryClient(
            server.url.href,
            { ...credential, origin: server.url.origin },
            { allowInsecureHttp: true },
        );
        const envelope = {
            kind: "source" as const,
            canonicalJson: native.canonicalJson,
            assets: [{ id: "docs/guides/send.md", bytes: f.bytes }],
        };
        expect((await client.push(envelope)).digest).toBe(native.digest);
        const coordinate = {
            kind: "source" as const,
            publisherId: "publisher",
            id: f.admission.release.contractId,
            version: f.admission.release.version,
        };
        const url = new URL(
            `/.cms/call/ulvia/repository/v1/assets/source/publisher/${encodeURIComponent(coordinate.id)}/${coordinate.version}/${encodeURIComponent("docs/guides/send.md")}`,
            server.url,
        );
        const response = await fetch(url);
        expect(response.headers.get("etag")).toBe(`"${f.document.digest}"`);
        expect(response.headers.get("content-type")).toContain("application/octet-stream");
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(f.bytes);
        const head = await fetch(url, { method: "HEAD" });
        expect(head.status).toBe(200);
        expect(await head.text()).toBe("");
        expect(Number(head.headers.get("content-length"))).toBe(f.bytes.byteLength);
        expect(
            (
                await fetch(
                    new URL(
                        `/.cms/call/ulvia/repository/v1/assets/source/publisher/${encodeURIComponent(coordinate.id)}/${coordinate.version}/${encodeURIComponent("docs/../private.md")}`,
                        server.url,
                    ),
                )
            ).status,
        ).toBe(404);
        const pulled = await client.pull(coordinate);
        expect(
            (await admitSourceReleaseJson(pulled.canonicalJson, { get: async () => null }, pulled.assets)).digest,
        ).toBe(native.digest);
        const api = (await sourceExecutionProjection(native)).api;
        const privateCoordinate = { ...coordinate, kind: "contract" as const, digest: api.digest };
        const source = new HttpProviderRepository("native", server.url.origin, { allowInsecureHttp: true });
        const imported = await loadDocumentedContract(source, privateCoordinate);
        expect(await imported.documentationAssets?.[0]?.bytes.text()).toBe(new TextDecoder().decode(f.bytes));
        let downloads = 0;
        await expect(
            loadDocumentedContract(
                {
                    get: (reference) => source.get(reference),
                    id: "invalid",
                    list: async () => [],
                    get: async () => f.bytes,
                    getAsset: async () => {
                        downloads++;
                        return f.bytes;
                    },
                },
                privateCoordinate,
                new TextEncoder().encode(api.canonicalJson.replace("Email", "Tampered")),
            ),
        ).rejects.toThrow("digest mismatch");
        expect(downloads).toBe(0);
        const restarted = new LocalSourceReleases(root);
        expect(await (await restarted.readAsset(native.digest, "docs/guides/send.md"))?.text()).toBe(
            new TextDecoder().decode(f.bytes),
        );
    } finally {
        server.stop(true);
        await application.close();
        await rm(root, { recursive: true, force: true });
    }
});

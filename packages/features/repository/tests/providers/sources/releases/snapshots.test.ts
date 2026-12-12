import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { FilesystemRepositorySourceStore } from "@bernouy/repository/repository/sources";
import { ownerFixture, jsonRequest } from "../../../repository-http/publicationFixtures";
import { sourceFixture } from "./fixture";

test("Source snapshots round-trip through both Registry read APIs and retain ownership and immutable writes", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-snapshots-"));
    const { application, credential, owner } = await ownerFixture(root, "example");
    try {
        const source = await sourceFixture();
        const request = (url: URL, init: RequestInit) => application.handle(new Request(url, init));
        const client = new RemoteRepositoryClient("https://repository.example", credential, { request });
        await client.push({
            kind: "source",
            canonicalJson: source.canonicalJson,
            assets: source.documentationAssets ?? [],
        });
        const input = {
            namespace: "example",
            namespaceRevision: 1,
            id: source.release.sourceId,
            version: source.release.version,
            kind: "source",
        };
        const snapshot = {
            sourceJson: JSON.stringify({ files: [{ path: "definition.json", content: source.canonicalJson }] }),
            releaseDigest: source.digest,
        };
        const put = (value: Record<string, unknown>, token = owner.token) =>
            application.handle(jsonRequest("/v1/artifact-source-snapshots/put", token, value));
        const get = (value = input, token = owner.token, path = "/v1/artifact-source-snapshots") =>
            application.handle(jsonRequest(path, token, value, "QUERY"));
        expect((await put({ ...input, ...snapshot })).status).toBe(200);
        expect((await put({ ...input, ...snapshot })).status).toBe(200);
        for (const path of ["/v1/artifact-source-snapshots", "/v1/source-snapshots/read"]) {
            const response = await get(input, owner.token, path);
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual(snapshot);
        }
        const foreign = await application.account("foreign-owner");
        for (const token of [foreign.token, "not-an-account-token"]) {
            expect((await get(input, token)).status).not.toBe(200);
            expect((await put({ ...input, ...snapshot }, token)).status).not.toBe(200);
        }
        for (const invalid of [
            { ...input, namespaceRevision: 2 },
            { ...input, id: "other/notes" },
        ]) {
            expect((await get(invalid)).status).toBe(409);
            expect((await put({ ...invalid, ...snapshot })).status).toBe(409);
        }
        expect((await put({ ...input, ...snapshot, releaseDigest: `sha256:${"0".repeat(64)}` })).status).toBe(409);
        expect((await put({ ...input, ...snapshot, sourceJson: "{}" })).status).toBe(409);
        expect(
            await new FilesystemRepositorySourceStore(root).getArtifact("source", "example", input.id, input.version),
        ).toEqual(snapshot);
        const other = await ownerFixture(join(root, "separate-instance"), "example");
        try {
            expect(
                (
                    await other.application.handle(
                        jsonRequest("/v1/artifact-source-snapshots", owner.token, input, "QUERY"),
                    )
                ).status,
            ).not.toBe(200);
            const isolated = await other.application.handle(
                jsonRequest("/v1/artifact-source-snapshots", other.owner.token, input, "QUERY"),
            );
            expect(isolated.status).toBe(200);
            expect(await isolated.json()).toBeNull();
        } finally {
            await other.application.close();
        }
    } finally {
        await application.close();
        await rm(root, { recursive: true, force: true });
    }
});

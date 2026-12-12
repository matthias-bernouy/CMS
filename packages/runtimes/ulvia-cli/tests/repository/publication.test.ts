import { writeSdkApiSourceFixture } from "../authoredSourceFixture";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../../src/cli";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { startTestRepository } from "./fixture";
import { prepareSourceBundle } from "@bernouy/repository/repository/authoring/build";

test("remote publication is account-authorized, immutable, atomic, and reversibly yankable", async () => {
    const data = await mkdtemp(join(tmpdir(), "ulvia-publication-source-"));
    const remoteRoot = await mkdtemp(join(tmpdir(), "ulvia-publication-target-"));
    const server = startTestRepository(remoteRoot);
    const source = await writeSdkApiSourceFixture(
        join(data, "sources", "cms.installations"),
        "ulvia/cms.installations",
    );
    try {
        await runCli(["release", source], { environment: { ULVIA_DATA_DIR: data }, log: () => undefined });
        const definition = JSON.parse(await readFile(join(source, "definition.json"), "utf8")) as {
            publisherId: string;
            sourceId: string;
            version: string;
        };
        const path = join(
            data,
            "repository",
            "sources",
            definition.publisherId,
            resourceName(definition.sourceId),
            `${definition.version}.json`,
        );
        const canonicalJson = await readFile(path, "utf8");
        const admission = (await prepareSourceBundle(source, { get: async () => null })).admission;
        const envelope = { kind: "source" as const, canonicalJson, assets: admission.documentationAssets ?? [] };
        await expect(new RemoteRepositoryClient(server.url).push(envelope)).rejects.toThrow(
            "authenticated namespace credential",
        );
        const client = new RemoteRepositoryClient(server.url, await server.claim());
        expect(await client.push(envelope)).toMatchObject({ added: true });
        expect(await client.push(envelope)).toMatchObject({ added: false });

        const catalogueUrl = `${server.url}/.cms/call/ulvia/repository/v1/catalogue`;
        const catalogue = () =>
            fetch(catalogueUrl, {
                method: "QUERY",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ kind: "source", limit: 256 }),
            });
        expect(((await (await catalogue()).json()) as { releases: unknown[] }).releases).toHaveLength(1);
        const coordinate = `${definition.publisherId}/${encodeURIComponent(definition.sourceId)}/${definition.version}`;
        const remoteCoordinate = {
            kind: "source" as const,
            publisherId: definition.publisherId,
            id: definition.sourceId,
            version: definition.version,
        };
        await client.yank(remoteCoordinate, "Known protocol defect");
        expect(((await (await catalogue()).json()) as { releases: unknown[] }).releases).toEqual([]);
        expect((await fetch(`${server.url}/.cms/call/ulvia/repository/v1/releases/source/${coordinate}`)).status).toBe(
            200,
        );

        await client.yank(remoteCoordinate, null);
        expect(((await (await catalogue()).json()) as { releases: unknown[] }).releases).toHaveLength(1);

        const changed = {
            kind: "source",
            canonicalJson: canonicalJson.replace("CMS Installations", "Changed CMS Installations"),
            assets: envelope.assets,
        } as const;
        await expect(client.push(changed)).rejects.toThrow("409");
        expect(
            await Bun.file(
                join(
                    remoteRoot,
                    "sources",
                    definition.publisherId,
                    resourceName(definition.sourceId),
                    `${definition.version}.json`,
                ),
            ).text(),
        ).toBe(canonicalJson);
    } finally {
        await server.stop();
        await Promise.all([
            rm(data, { recursive: true, force: true }),
            rm(remoteRoot, { recursive: true, force: true }),
        ]);
    }
}, 30_000);

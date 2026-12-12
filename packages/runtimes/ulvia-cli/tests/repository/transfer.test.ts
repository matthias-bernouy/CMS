import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { runCli } from "../../src/cli";
import { LocalArtifactFiles, LocalCollectionRepository } from "@bernouy/repository/repository/filesystem";
import { startTestRepository } from "./fixture";
import { InMemorySourceCatalogue, planSourcePublications } from "@bernouy/repository/sources";
import { compileOfficialSources } from "@bernouy/ulvia-provider/build";

test("CLI push and pull preserve every official artifact kind through a remote repository", async () => {
    const sourceData = await mkdtemp(join(tmpdir(), "ulvia-push-source-"));
    const targetData = await mkdtemp(join(tmpdir(), "ulvia-pull-target-"));
    const remoteRoot = await mkdtemp(join(tmpdir(), "ulvia-push-target-"));
    const server = startTestRepository(remoteRoot);
    const repositoryRoot = resolve(import.meta.dir, "../../dist/bootstrap");
    const compiled = await planSourcePublications(new InMemorySourceCatalogue(), await compileOfficialSources());
    const sourceIds = compiled.map(({ release }) => release.sourceId);
    const environment = (data: string) => ({
        ULVIA_DATA_DIR: data,
        ULVIA_REPOSITORY_URL: server.url,
    });
    const catalogue = async (kind: string) =>
        (await (
            await fetch(`${server.url}/.cms/call/ulvia/repository/v1/catalogue`, {
                method: "QUERY",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ kind, limit: 256 }),
            })
        ).json()) as { releases: unknown[] };
    try {
        await server.connect(sourceData);
        await server.claim("ulvia.test");
        await runCli(["release", resolve(import.meta.dir, "../../../../../infra/releases")], {
            environment: environment(sourceData),
            log: () => undefined,
        });
        for (const sourceId of sourceIds) {
            const directory = join(repositoryRoot, "sources", resourceName(sourceId));
            const definition = (await Bun.file(join(directory, "definition.json")).json()) as { version: string };
            const coordinate = `${sourceId}@${definition.version}`;
            await runCli(["push", "source", coordinate], {
                environment: environment(sourceData),
                log: () => undefined,
            });
            await runCli(["pull", "source", coordinate], {
                environment: environment(targetData),
                log: () => undefined,
            });
        }

        const index = await Bun.file(join(repositoryRoot, "index.json")).json();
        for (const path of index.workflows as string[]) {
            const release = await Bun.file(join(repositoryRoot, path)).json();
            const coordinate = `${release.workflowId}@${release.version}`;
            await runCli(["push", "workflow", coordinate], {
                environment: environment(sourceData),
                log: () => undefined,
            });
            await runCli(["pull", "workflow", coordinate], {
                environment: environment(targetData),
                log: () => undefined,
            });
        }
        const accessVersion = await definitionVersion(join(repositoryRoot, "sources", "cms.access"));
        const client = new RemoteRepositoryClient(server.url, await server.claim());
        const accessCoordinate = {
            kind: "source",
            publisherId: "ulvia",
            id: "ulvia/cms.access",
            version: accessVersion,
        } as const;
        await client.yank(accessCoordinate, "Temporarily unavailable");
        expect(
            (
                (await (
                    await fetch(`${server.url}/.cms/call/ulvia/repository/v1/catalogue`, {
                        method: "QUERY",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ kind: "source", limit: 256 }),
                    })
                ).json()) as { releases: unknown[] }
            ).releases,
        ).toHaveLength(sourceIds.length - 1);
        expect(
            (
                await fetch(
                    `${server.url}/.cms/call/ulvia/repository/v1/releases/source/ulvia/ulvia%2Fcms.access/${accessVersion}`,
                )
            ).status,
        ).toBe(200);
        await client.yank(accessCoordinate, null);

        const collectionDirectory = resolve(import.meta.dir, "../stack/fixtures/smoke-kit");
        const collectionVersion = await definitionVersion(collectionDirectory);
        const collectionCoordinate = `ulvia.test/smoke-kit@${collectionVersion}`;
        await runCli(["release", collectionDirectory], {
            environment: environment(sourceData),
            log: () => undefined,
        });
        await runCli(["push", "collection", collectionCoordinate], {
            environment: environment(sourceData),
            log: () => undefined,
        });
        await runCli(["pull", "collection", collectionCoordinate], {
            environment: environment(targetData),
            log: () => undefined,
        });

        expect(await new LocalArtifactFiles(join(targetData, "repository")).list("sources")).toHaveLength(
            sourceIds.length,
        );
        expect(await new LocalArtifactFiles(join(targetData, "repository")).list("providers")).toHaveLength(0);
        expect(await new LocalArtifactFiles(join(targetData, "repository")).list("workflows")).toHaveLength(3);
        expect(await new LocalCollectionRepository(join(targetData, "repository")).list()).toHaveLength(1);

        const archive = {
            publisherId: "ulvia.test",
            collectionId: "ulvia.test/smoke-kit",
            version: collectionVersion,
            namespaceRevision: 1,
        };
        await server.application.service.archives.change(
            { ...archive, expectedRevision: 0, reason: "Superseded" },
            true,
            "fixture-owner",
        );
        expect((await catalogue("collection")).releases).toEqual([]);
        await server.application.service.archives.change({ ...archive, expectedRevision: 1 }, false, "fixture-owner");
        expect((await catalogue("collection")).releases).toHaveLength(1);
    } finally {
        await server.stop();
        await Promise.all(
            [sourceData, targetData, remoteRoot].map((path) => rm(path, { recursive: true, force: true })),
        );
    }
    // Includes explicit authored collection compilation and transfer.
}, 60_000);

async function definitionVersion(directory: string): Promise<string> {
    return ((await Bun.file(join(directory, "definition.json")).json()) as { version: string }).version;
}

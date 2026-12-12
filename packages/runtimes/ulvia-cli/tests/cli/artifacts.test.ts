import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runCli } from "../../src/cli";
import { LocalArtifactFiles } from "@bernouy/repository/repository/filesystem";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { HttpProviderRepository } from "@bernouy/repository/providers/http";
import { sourceFilesFixture } from "../release/sources/fixture";
import { startTestRepository } from "../repository/fixture";

test("CLI publishes Sources with verified assets and refuses retired artifact roots without cache writes", async () => {
    const f = await sourceFilesFixture();
    const data = join(f.root, "data");
    const cache = join(data, "repository");
    const options = { environment: { ULVIA_DATA_DIR: data }, log: () => undefined };
    try {
        const retired = join(f.root, "retired");
        await mkdir(retired);
        for (const kind of ["contract", "provider-manifest"]) {
            await writeFile(join(retired, "definition.json"), JSON.stringify({ kind }));
            await expect(runCli(["release", retired], options)).rejects.toThrow("must declare kind");
        }
        const sources = new LocalSourceReleases(cache);
        expect((await sources.page({ limit: 1 })).items).toEqual([]);
        await runCli(["release", f.directory], options);
        await runCli(["release", f.directory], options);
        expect((await sources.page({ limit: 100 })).items).toHaveLength(1);
        expect((await sources.get(f.source.release.sourceId, f.source.release.version))?.digest).toBe(f.source.digest);
        const files = new LocalArtifactFiles(cache);
        expect(await files.list("contracts")).toEqual([]);
        expect(await files.list("providers")).toEqual([]);
        const server = startTestRepository(cache);
        try {
            const reader = new HttpProviderRepository("local", server.url);
            expect(await reader.list("contract")).toHaveLength(1);
            expect(await reader.list("provider-manifest")).toHaveLength(1);
            for (const kind of ["contract", "provider-manifest"]) {
                const response = await fetch(`${server.url}/.cms/call/ulvia/repository/v1/catalogue`, {
                    method: "QUERY",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ kind, limit: 256 }),
                });
                expect(response.status).toBeGreaterThanOrEqual(400);
                expect(response.status).toBeLessThan(500);
                await response.body?.cancel();
            }
        } finally {
            await server.stop();
        }
        await runCli(["prune"], options);
        expect((await sources.page({ limit: 1 })).items).toEqual([]);
    } finally {
        await f.close();
    }
});

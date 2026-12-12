import { expect, test } from "bun:test";
import { rename, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { runCli } from "../../../src/cli";
import { prepareSourceResource } from "../../../src/commands/release/source";
import { sourceFilesFixture } from "./fixture";

test("Source release retains exact nested documentation and fixture bytes from real directories", async () => {
    const f = await sourceFilesFixture();
    try {
        const data = join(f.root, "data");
        await runCli(["release", f.directory], { environment: { ULVIA_DATA_DIR: data }, log: () => undefined });
        const catalogue = new LocalSourceReleases(join(data, "repository"));
        const stored = await catalogue.get(f.source.release.sourceId, f.source.release.version);
        expect(stored?.digest).toBe(f.source.digest);
        for (const [path, bytes] of f.files) {
            if (path === "definition.json") {
                continue;
            }
            const id = path.startsWith("fixtures/") ? path.slice("fixtures/".length) : path;
            expect(await catalogue.readAsset(f.source.digest, id).then((value) => value?.text())).toBe(
                await bytes.text(),
            );
        }
    } finally {
        await f.close();
    }
});

test.each([
    ".",
    "docs",
    "docs/nested",
    "fixtures",
    "docs/nested/overview.md",
    "fixtures/image.sample.bin",
    "definition.json",
])("Source preparation and release refuse symbolic path component %s before retaining artifacts", async (path) => {
    const f = await sourceFilesFixture();
    try {
        const owned = path === "." ? f.directory : join(f.directory, path);
        const outside = join(f.root, "outside");
        await rename(owned, outside);
        await symlink(outside, owned);
        await expect(prepareSourceResource(f.directory, { get: async () => null })).rejects.toThrow();
        const data = join(f.root, "data");
        await expect(
            runCli(["release", f.directory], { environment: { ULVIA_DATA_DIR: data }, log: () => undefined }),
        ).rejects.toThrow();
        expect((await new LocalSourceReleases(join(data, "repository")).page({ limit: 1 })).items).toEqual([]);
    } finally {
        await f.close();
    }
});

test("Source preparation still refuses changed fixture and documentation bytes", async () => {
    for (const path of ["docs/nested/overview.md", "fixtures/image.sample.bin"]) {
        const f = await sourceFilesFixture();
        try {
            const original = await f.files.get(path)!.text();
            await writeFile(join(f.directory, path), "x".repeat(Buffer.byteLength(original)));
            await expect(prepareSourceResource(f.directory, { get: async () => null })).rejects.toThrow();
            await writeFile(join(f.directory, path), original + "exceeds declared bytes");
            await expect(prepareSourceResource(f.directory, { get: async () => null })).rejects.toThrow("bound");
        } finally {
            await f.close();
        }
    }
});

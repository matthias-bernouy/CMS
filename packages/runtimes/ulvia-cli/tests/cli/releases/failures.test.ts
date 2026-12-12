import { expect, test } from "bun:test";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { batchFixture } from "./fixtures";

test("missing or cyclic exact parent pins fail before writing the local cache", async () => {
    for (const cyclic of [false, true]) {
        const f = await batchFixture();
        try {
            const pinParent = async (id: string, parent: string) => {
                const directory = await f.sourceRelease(id);
                const file = join(directory, "definition.json");
                const definition = JSON.parse(await readFile(file, "utf8"));
                definition.extends = {
                    sourceId: `batch/${parent}`,
                    version: "1.0.0",
                    digest: "sha256:" + "0".repeat(64),
                };
                await writeFile(file, JSON.stringify(definition));
            };
            await pinParent("batch.first", "batch.second");
            if (cyclic) {
                await pinParent("batch.second", "batch.first");
            }
            await expect(f.run(["release", f.source, "--recursive"])).rejects.toThrow();
            expect(await f.files.list("sources")).toEqual([]);
            expect(f.output).toEqual([]);
        } finally {
            await f.close();
        }
    }
});

test("retired Provider roots refuse before a valid Source is written", async () => {
    const f = await batchFixture();
    try {
        await f.sourceRelease("batch.valid");
        const provider = join(f.source, "batch.provider");
        await mkdir(provider);
        await writeFile(
            join(provider, "definition.json"),
            JSON.stringify({
                kind: "provider-manifest",
                providerId: "ulvia/batch.provider",
                version: "1.0.0",
            }),
        );
        await expect(f.run(["release", f.source, "--recursive"])).rejects.toThrow();
        expect(await f.files.list("sources")).toEqual([]);
        expect(await f.files.list("providers")).toEqual([]);
    } finally {
        await f.close();
    }
});

test("duplicate coordinates are rejected even when their source bytes match", async () => {
    const f = await batchFixture();
    try {
        await f.sourceRelease("batch.same", { group: "first" });
        await f.sourceRelease("batch.same", { group: "second" });
        await expect(f.run(["release", f.source, "--recursive"])).rejects.toThrow(
            "Duplicate Source release coordinate",
        );
        expect(await f.files.list("sources")).toEqual([]);
    } finally {
        await f.close();
    }
});

test("discovery rejects empty roots, unsupported definitions and symbolic links", async () => {
    const f = await batchFixture();
    try {
        await expect(f.run(["release", f.source, "--recursive"])).rejects.toThrow("No authored release resources");
        const invalid = join(f.root, "invalid");
        await mkdir(invalid);
        await writeFile(join(invalid, "definition.json"), JSON.stringify({ kind: "bloc" }));
        await expect(f.run(["release", invalid, "--recursive"])).rejects.toThrow("Unsupported release root kind");
        await symlink(invalid, join(f.source, "linked"));
        await expect(f.run(["release", f.source, "--recursive"])).rejects.toThrow("symbolic links");
    } finally {
        await f.close();
    }
});

test("recursive release rejects symbolic definition files and ambiguous flags", async () => {
    const f = await batchFixture();
    try {
        const definition = join(f.root, "definition.json");
        await writeFile(definition, JSON.stringify({ kind: "contract" }));
        await symlink(definition, join(f.source, "definition.json"));
        await expect(f.run(["release", f.source, "--recursive"])).rejects.toThrow("regular file");
        await expect(f.run(["release", f.source, "--recursive", "--recursive"])).rejects.toThrow("Usage");
        await expect(f.run(["release", f.source, "--unknown"])).rejects.toThrow("Usage");
    } finally {
        await f.close();
    }
});

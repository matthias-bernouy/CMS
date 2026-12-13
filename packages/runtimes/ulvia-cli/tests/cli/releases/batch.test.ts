import { sourceFixture } from "../../../../../features/repository/tests/providers/sources/releases/fixture";
import { admitSourceRelease, sourceHostname } from "@bernouy/ulvia-sources";
import { expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { writeAuthoredSourceFixture } from "../../authoredSourceFixture";
import { join, resolve } from "node:path";
import { LocalCollectionRepository } from "@bernouy/repository/repository/filesystem";
import { batchFixture } from "./fixtures";

test("recursive release orders dependencies independently of directory names and remains idempotent", async () => {
    const f = await batchFixture();
    try {
        await f.sourceRelease("z.provider");
        await f.sourceRelease("a.consumer", { parent: "z.provider" });
        await f.run(["release", f.source, "--recursive"]);
        expect(f.output[0]).toStartWith("+ source batch/z.provider@1.0.0");
        expect(f.output[1]).toStartWith("+ source batch/a.consumer@1.0.0");
        expect(await f.files.list("sources")).toHaveLength(2);
        f.output.length = 0;
        await f.run(["release", "--recursive", f.source]);
        expect(f.output.filter((line) => line.startsWith("= source"))).toHaveLength(2);
        expect(f.output.at(-1)).toBe("Prepared 2 local releases.");
    } finally {
        await f.close();
    }
});

test("recursive release respects semantic version order across grouped sources", async () => {
    const f = await batchFixture();
    try {
        await f.sourceRelease("batch.example", { group: "v10", version: "1.10.0" });
        await f.sourceRelease("batch.example", { group: "v2", version: "1.2.0" });
        await f.run(["release", f.source, "--recursive"]);
        expect(f.output[0]).toContain("@1.2.0");
        expect(f.output[1]).toContain("@1.10.0");
    } finally {
        await f.close();
    }
});

test("recursive release prepares the SDK Sources and workflows without collections without descending into owned sources", async () => {
    const f = await batchFixture();
    const source = resolve(import.meta.dir, "../../../../../../infra/releases");
    try {
        await f.run(["release", source, "--recursive"]);
        expect(await f.files.list("contracts")).toHaveLength(0);
        expect(await f.files.list("providers")).toHaveLength(0);
        expect(await f.files.list("workflows")).toHaveLength(3);
        const collections = await new LocalCollectionRepository(join(f.data, "repository")).list();
        expect(collections).toEqual([]);
        expect(await f.files.list("sources")).toHaveLength(25);
        expect(f.output[0]).toStartWith("+ source ulvia/");
        expect(f.output.at(-1)).toBe("Prepared 28 local releases.");
    } finally {
        await f.close();
    }
}, 30_000);

test("recursive release preserves verified contract fixture bytes", async () => {
    const f = await batchFixture();
    try {
        const fixtures = resolve(import.meta.dir, "../../../../../platform/sources/fixtures/language/protocol-v1");
        const directory = join(f.source, "communication.receipt");
        await writeAuthoredSourceFixture(directory, await readFile(join(fixtures, "mock.contract.json")));
        const asset = await readFile(join(fixtures, "mock-assets/receipt.svg"));
        await mkdir(join(directory, "fixtures"));
        await writeFile(join(directory, "fixtures/receipt.svg"), asset);
        await f.run(["release", f.source, "--recursive"]);
        const stored = await f.files.get("sources", "ulvia", "ulvia/communication.receipt", "0.1.0");
        expect(stored).not.toBeNull();
        expect(await f.files.fixture(stored!.toString("utf8"), "receipt.svg", "sources")).toEqual(asset);
    } finally {
        await f.close();
    }
});

test("authored Source directories resolve exact parents before dependents and replay immutably", async () => {
    const f = await batchFixture();
    try {
        const parent = await sourceFixture("batch/z.parent");
        const child = await admitSourceRelease(
            {
                ...parent.release,
                sourceId: "batch/a.child",
                hostname: await sourceHostname("batch/a.child"),
                capabilities: parent.release.capabilities.map((capability) => ({
                    ...capability,
                    id: "child.available",
                    bindings: capability.bindings.map((binding) => ({ ...binding, path: "/child" })),
                })),
                extends: { sourceId: parent.release.sourceId, version: parent.release.version, digest: parent.digest },
            },
            { get: async () => parent },
            parent.documentationAssets,
        );
        for (const source of [child, parent]) {
            const directory = join(f.source, source.release.sourceId.split("/")[1]!);
            await mkdir(join(directory, "docs"), { recursive: true });
            await writeFile(join(directory, "definition.json"), source.canonicalJson);
            for (const asset of source.documentationAssets ?? []) {
                await writeFile(join(directory, asset.id), new Uint8Array(await asset.bytes.arrayBuffer()));
            }
        }
        await f.run(["release", f.source, "--recursive"]);
        expect(f.output[0]).toStartWith("+ source batch/z.parent@");
        expect(f.output[1]).toStartWith("+ source batch/a.child@");
        expect(await f.files.list("sources")).toHaveLength(2);
        expect(await f.files.list("contracts")).toEqual([]);
        expect(await f.files.list("providers")).toEqual([]);
        await f.run(["release", f.source, "--recursive"]);
        expect(f.output.at(-1)).toBe("Prepared 2 local releases.");
    } finally {
        await f.close();
    }
});

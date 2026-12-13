import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { LocalCollectionRepository, LocalRepositoryYanks } from "@bernouy/repository/repository/filesystem";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { sourceFixture } from "../../../../../features/repository/tests/providers/sources/releases/fixture";
import { pushFixture } from "./fixtures";

test("push all orders inherited contracts and omits locally yanked releases", async () => {
    const f = await pushFixture();
    try {
        await f.sourceRelease("z.provider");
        await f.sourceRelease("a.consumer", { parent: "z.provider" });
        await f.sourceRelease("hidden.example");
        await f.run(["release", f.source, "--recursive"]);
        await new LocalRepositoryYanks(join(f.data, "repository")).set(
            "source",
            "ulvia",
            "ulvia/hidden.example",
            "1.0.0",
            "Local withdrawal",
        );
        f.output.length = 0;
        await f.run(["push", "all"]);
        expect(f.output[1]).toStartWith("+ source ulvia/z.provider@");
        expect(f.output[2]).toStartWith("+ source ulvia/a.consumer@");
        expect(await f.remoteFiles.list("sources")).toHaveLength(2);
        expect(await f.remoteFiles.get("sources", "ulvia", "ulvia/hidden.example", "1.0.0")).toBeNull();
        expect(f.output.at(-1)).toBe("Published 2 local releases.");
        await expect(f.run(["push", "ulvia/hidden.example@1.0.0"])).rejects.toThrow("locally yanked");
    } finally {
        await f.close();
    }
});

test("push all publishes SDK artifacts without builtin collections, then inferred Source pushes are idempotent", async () => {
    const f = await pushFixture();
    const source = resolve(import.meta.dir, "../../../dist/bootstrap");
    try {
        await f.run(["release", resolve(import.meta.dir, "../../../../../../infra/releases")]);
        f.output.length = 0;
        await f.run(["push", "all"]);
        expect(await f.remoteFiles.list("contracts")).toHaveLength(0);
        expect(await f.remoteFiles.list("providers")).toHaveLength(0);
        expect(await f.remoteFiles.list("workflows")).toHaveLength(3);
        expect(await f.remoteFiles.get("workflows", "ulvia", "ulvia/form-submission-email", "2.0.0")).not.toBeNull();
        expect(await new LocalCollectionRepository(f.remote).list()).toEqual([]);
        expect(f.output.slice(1, 26).every((line) => line.startsWith("+ source"))).toBe(true);
        expect(await f.remoteFiles.list("sources")).toHaveLength(25);
        expect(f.output.at(-1)).toBe("Published 28 local releases.");
        const provider = JSON.parse(await readFile(join(source, "sources/cms.content/definition.json"), "utf8"));
        await f.run(["push", `${provider.sourceId}@${provider.version}`]);
        expect(f.output.at(-1)).toStartWith("= source");
    } finally {
        await f.close();
    }
}, 45_000);

test("push all publishes cached Source versions in SemVer order rather than filename order", async () => {
    const f = await pushFixture();
    try {
        const local = new LocalSourceReleases(join(f.data, "repository"));
        for (const version of ["1.2.0", "1.10.0"]) {
            await local.publish(await sourceFixture("ulvia/notes", { version }));
        }
        expect((await local.page({ limit: 10 })).items.map(({ release }) => release.version)).toEqual([
            "1.10.0",
            "1.2.0",
        ]);
        f.output.length = 0;
        await f.run(["push", "all"]);
        expect(f.output.filter((line) => line.startsWith("+ source"))).toEqual([
            expect.stringContaining("ulvia/notes@1.2.0"),
            expect.stringContaining("ulvia/notes@1.10.0"),
        ]);
        expect((await new LocalSourceReleases(f.remote).page({ limit: 10 })).items).toHaveLength(2);
    } finally {
        await f.close();
    }
});

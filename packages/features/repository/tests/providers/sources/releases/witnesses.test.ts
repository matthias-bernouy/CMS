import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalRepositoryYanks } from "@bernouy/repository/repository/filesystem";
import { LocalSourceReleases, InMemorySourceCatalogue } from "@bernouy/repository/sources";
import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { sourceApiReadThrough } from "repository/repository/sources/releases/projections/readThrough";
import { sourceFixture } from "./fixture";

test("published Source witnesses combine with installed Sources without bypassing withdrawal", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-witness-"));
    try {
        const local = new LocalSourceReleases(root);
        const installed = new InMemorySourceCatalogue();
        const shared = await sourceFixture();
        await installed.publish(shared);
        const catalogue = sourceApiReadThrough(new SourceApiCatalogue(local), new SourceApiCatalogue(installed));
        const fallback = await catalogue.get(shared.release.sourceId, shared.release.version);
        expect(fallback?.admission.release.contractId).toBe(shared.release.sourceId);
        expect(
            await catalogue
                .readDocumentation?.(fallback!.admission.digest, "overview.md")
                .then((document) => document?.text()),
        ).toContain("Notes");
        const extra = await sourceFixture("example/published");
        await local.publish(extra);
        expect((await catalogue.list()).map((record) => record.admission.release.contractId).sort()).toEqual([
            "example/notes",
            "example/published",
        ]);
        await local.publish(shared);
        expect(await catalogue.list()).toHaveLength(2);
        const before = await catalogue.revision!();
        await new LocalRepositoryYanks(root).set("source", "example", "example/notes", "1.0.0", "Withdraw");
        expect(await catalogue.revision!()).not.toBe(before);
        expect((await catalogue.get("example/notes", "1.0.0"))?.yank).toBeDefined();
        expect((await catalogue.findByDigest(fallback!.admission.digest))?.yank).toBeDefined();
        expect(
            (await catalogue.list()).find((record) => record.admission.digest === fallback!.admission.digest)?.yank,
        ).toBeDefined();
        expect((await new SourceApiCatalogue(installed).get("example/notes", "1.0.0"))?.yank).toBeUndefined();
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

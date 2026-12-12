import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { admitContractRelease, verifyStoredContractReleaseJson } from "@bernouy/ulvia-sources/language";
import { InMemoryReleaseCatalogue } from "repository/contracts/default-implementation/memory/InMemoryReleaseCatalogue";
import { LocalArtifactFiles } from "repository/repository/filesystem/artifacts/files";
import { LocalSourceReleases } from "repository/repository/sources/releases/filesystem";
import { SourceApiCatalogue } from "repository/repository/sources/releases/projections/catalogue";
import { sourceFixture } from "../../../../../../platform/sources/tests/fixture";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { LocalRepositoryYanks } from "repository/repository/filesystem/yanks";
import { contractDocument } from "../../../../../../platform/sources/tests/language/support/fixtures";

test("reused stored admissions do not share mutable catalogue metadata", async () => {
    const release = await admitContractRelease(contractDocument());
    const first = new InMemoryReleaseCatalogue();
    const second = new InMemoryReleaseCatalogue();
    const a = await first.restore(release.canonicalJson, release.digest, "2026-01-01T00:00:00Z");
    const b = await second.restore(release.canonicalJson, release.digest, "2026-02-01T00:00:00Z");
    expect(a.admission).toBe(b.admission);
    expect(a.publishedAt).not.toBe(b.publishedAt);
    await first.setYank(release.release.contractId, release.release.version, { reason: "Withdrawn" });
    await first.setDeprecation(release.release.contractId, release.release.version, { reason: "Deprecated" });
    expect((await first.findByDigest(release.digest))?.yank).toEqual({ reason: "Withdrawn" });
    expect((await second.findByDigest(release.digest))?.yank).toBeUndefined();
    expect((await second.findByDigest(release.digest))?.deprecation).toBeUndefined();
    await first.setYank(release.release.contractId, release.release.version, null);
    expect((await first.findByDigest(release.digest))?.yank).toBeUndefined();
});

test("new publication still revalidates complete artifacts after stored structure is warm", async () => {
    const release = await admitContractRelease(contractDocument());
    await verifyStoredContractReleaseJson(release.canonicalJson, release.digest);
    const catalogue = new InMemoryReleaseCatalogue();
    const forged = { ...release, release: { ...release.release, name: "Altered" } };
    await expect(catalogue.publish(forged)).rejects.toThrow("integrity verification");
    expect(await catalogue.list()).toEqual([]);
    await expect(
        catalogue.publish({ ...release, fixtureAssets: [{ id: "unexpected", bytes: new Blob(["bad"]) }] }),
    ).rejects.toThrow("unexpected fixture");
    expect(await catalogue.list()).toEqual([]);
});

test("filesystem readers keep current yanks, owner coordinates and corrupt bytes checks", async () => {
    const root = await mkdtemp(join(tmpdir(), "stored-admission-isolation-"));
    try {
        const release = await admitSourceRelease(await sourceFixture(), { get: async () => null });
        const { publisherId, sourceId, version } = release.release;
        const roots = [join(root, "one"), join(root, "two")];
        for (const directory of roots) {
            await new LocalSourceReleases(directory).publish(release);
        }
        const yanks = new LocalRepositoryYanks(roots[0]!);
        const reader = () => new LocalSourceReleases(roots[0]!);
        const other = new LocalSourceReleases(roots[1]!);
        expect((await other.get(sourceId, version))?.digest).toBe((await reader().get(sourceId, version))?.digest);
        const view = new SourceApiCatalogue(reader());
        const independent = new SourceApiCatalogue(other);
        await view.list();
        await yanks.set("source", publisherId, sourceId, version, "Withdrawn");
        expect((await view.get(sourceId, version))?.yank).toBeDefined();
        expect((await independent.get(sourceId, version))?.yank).toBeUndefined();
        await yanks.set("source", publisherId, sourceId, version, null);
        expect((await view.get(sourceId, version))?.yank).toBeUndefined();
        await new LocalArtifactFiles(roots[1]!).store(
            "sources",
            publisherId,
            "example/other",
            version,
            release.canonicalJson,
        );
        await expect(other.get("example/other", version)).rejects.toThrow("coordinate mismatch");
        await expect(other.page({ limit: 100 })).rejects.toThrow("coordinate mismatch");
        await writeFile(join(roots[0]!, "sources", publisherId, "notes", `${version}.json`), "{");
        await expect(reader().get(sourceId, version)).rejects.toThrow("malformed JSON");
        await expect(reader().page({ limit: 100 })).rejects.toThrow("malformed JSON");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

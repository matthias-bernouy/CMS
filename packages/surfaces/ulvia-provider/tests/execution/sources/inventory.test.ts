import { expect, test } from "bun:test";
import { assembleSourceReleases } from "@bernouy/ulvia-sources/assembly";
import { parseProviderManifest } from "@bernouy/ulvia-sources/execution";
import {
    compileOfficialFeatures,
    compileOfficialSourceInventory,
    compileOfficialSourceArtifact,
} from "@bernouy/ulvia-provider/build";
import { loadOfficialSourceInventory } from "@bernouy/ulvia-provider/sources";
import host from "../../../src/exports/provider/definition.json";

test("the official native inventory retains all 21 exact Source publications and 19 independently mountable implementations", async () => {
    const compilation = compileOfficialSourceInventory();
    expect(compileOfficialSourceInventory()).toBe(compilation);
    const native = await compilation;
    const retained = await compileOfficialFeatures();
    const before = await assembleSourceReleases(
        parseProviderManifest({ ...host, implementations: retained.implementations }),
        retained.contracts,
    );
    expect(native.sources).toHaveLength(21);
    expect(native.implementations).toHaveLength(19);
    expect(native.sources.map(({ canonicalJson }) => canonicalJson).sort()).toEqual(
        before.map(({ canonicalJson }) => canonicalJson).sort(),
    );
    const loading = loadOfficialSourceInventory();
    expect(loadOfficialSourceInventory()).toBe(loading);
    const loaded = await loading;
    expect(loaded.implementations.map(({ source }) => source.digest)).toEqual(
        native.implementations.map(({ source }) => source.digest),
    );
    const artifact = await compileOfficialSourceArtifact();
    for (const claim of artifact.implementations) {
        const source = loaded.sources.find(({ release }) => release.sourceId === claim.sourceId)!;
        expect(Object.hasOwn(claim, "apiDigest")).toBe(false);
        expect(claim.sourceDigest).toBe(source.digest);
        expect(claim.requires).toEqual(source.release.requires);
    }
});

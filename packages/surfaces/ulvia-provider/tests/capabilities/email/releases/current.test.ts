import { expect, test } from "bun:test";
import {
    compileOfficialFeatures,
    compileRetainedFeatures,
    compileOfficialManifest,
    readHistoricalContracts,
} from "@bernouy/ulvia-provider/build";
import { InMemoryReleaseCatalogue, publishContractSet } from "@bernouy/repository/contracts/catalogue";
import baseline from "./data/baseline.json";
import expected from "./data/http.json";

test("pre-cutover released bytes retain every originally reviewed digest", async () => {
    const digests = new Set(Object.values(baseline));
    const historical = (await readHistoricalContracts()).filter(({ digest }) => digests.has(digest));
    expect(Object.fromEntries(historical.map(({ release, digest }) => [release.contractId, String(digest)]))).toEqual(
        baseline,
    );
});

test("current HTTP releases pin every schema, mock, binding, document digest and parent identity", async () => {
    const compiled = await compileOfficialFeatures();
    expect(
        Object.fromEntries(
            compiled.contracts.map(({ release, digest }) => [
                release.contractId,
                { version: release.version, digest: String(digest) },
            ]),
        ),
    ).toEqual(expected);
});

test("the HTTP manifest claims the exact SDK inventory and preserves required domain dependencies", async () => {
    const catalogue = new InMemoryReleaseCatalogue();
    const compiled = await compileOfficialFeatures();
    await publishContractSet(catalogue, compiled.contracts);
    const manifest = await compileOfficialManifest(catalogue, compiled);
    expect(manifest.manifest.version).toBe("2.3.0");
    expect(manifest.manifest.implementations).toHaveLength(19);
    expect(
        manifest.manifest.implementations
            .find(({ contractId }) => contractId === "ulvia/cms.forms")!
            .requires.map(({ versionRange, ...requirement }) => ({
                ...requirement,
                versionRange: String(versionRange),
            })),
    ).toEqual([
        { contractId: "ulvia/cms.events", capabilityId: "events.publish", versionRange: "^1.0.0", optional: false },
    ]);
    for (const implementation of manifest.manifest.implementations) {
        expect(String(implementation.digest)).toBe(expected[implementation.contractId as keyof typeof expected].digest);
    }
});

test("the previous Content, Authoring and Installations HTTP pins remain explicitly executable", async () => {
    const builds = await compileRetainedFeatures();
    const pins = builds.flatMap((build) => build.implementations);
    for (const [contractId, version, digest] of [
        ["ulvia/cms.content", "2.0.0", "sha256:0d63ac98cd564d199a0292dc094aa6d0f6978a311dafe2e68ec65bee21e81ec4"],
        ["ulvia/cms.authoring", "2.0.0", "sha256:4d14ffc37365b655c403b6dddb15eaccee4cb0275a59b31046d3600f8266890b"],
        ["ulvia/cms.installations", "2.0.1", "sha256:a076d0f738156169d84ccb56d72fed9ab7e13575d7c312e61d8eea1f451f3f3a"],
    ]) {
        expect(pins).toContainEqual(expect.objectContaining({ contractId, version, digest }));
    }
});

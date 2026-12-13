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
    expect(manifest.manifest.version).toBe("3.0.0");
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
        { contractId: "ulvia/cms.events", capabilityId: "initiators.capture", versionRange: "^1.0.0", optional: false },
    ]);
    for (const implementation of manifest.manifest.implementations) {
        expect(String(implementation.digest)).toBe(expected[implementation.contractId as keyof typeof expected].digest);
    }
});

test("the first Source epoch admits no previous-platform execution aliases", async () => {
    expect(await compileRetainedFeatures()).toEqual([]);
});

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

test("the first Source epoch archives reviewed predecessors without previous-platform execution aliases", async () => {
    const historical = await readHistoricalContracts();
    for (const [id, digest] of [
        ["ulvia/cms.forms", "sha256:ed1777a0b3ff050415039cbfe98f530a0ef7006fc0825ad969eb609a4dab2af5"],
        ["ulvia/cms.installations", "sha256:f8f2e4bb50bd2f95b417bf5c04683b9b13b1fbb7c8a9b622e4fef4689d910ef1"],
    ] as const) {
        expect(historical.find(({ release }) => release.contractId === id && release.version === "3.0.0")?.digest).toBe(
            digest,
        );
    }
    expect(await compileRetainedFeatures()).toEqual([]);
});

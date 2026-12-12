import { expect, test } from "bun:test";
import {
    compileOfficialFeatures,
    compileRetainedFeatures,
    readHistoricalContracts,
} from "@bernouy/ulvia-provider/build";
import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";
import baseline from "./data/baseline.json";

test("withdrawn protocols and connection operations remain readable without an executable compatibility claim", async () => {
    const builds = await compileRetainedFeatures();
    const implemented = new Set(builds.flatMap(({ implementations }) => implementations.map(({ digest }) => digest)));
    const historical = await readHistoricalContracts();
    let retired = 0;
    for (const release of historical) {
        if (
            release.release.capabilities.some(
                (capability) =>
                    capability.id.includes("mcp") || capability.bindings.some(({ transport }) => transport === "mcp"),
            )
        ) {
            retired++;
            expect(implemented.has(release.digest)).toBe(false);
        }
    }
    expect(retired).toBeGreaterThan(30);
    expect(
        builds.some(({ implementations }) =>
            implementations.some(({ contractId }) => contractId === "ulvia/cms.forms"),
        ),
    ).toBe(false);
});

test("the HTTP cutover is explicitly major and cannot be mistaken for a consumer-compatible system upgrade", async () => {
    const current = await compileOfficialFeatures();
    const historical = await readHistoricalContracts();
    for (const contractId of [
        "ulvia/cms.access",
        "ulvia/cms.installations",
        "ulvia/cms.content",
        "ulvia/cms.hosting",
        "ulvia/cms.authoring",
        "ulvia/cms.files",
        "ulvia/cms.forms",
    ]) {
        const digest = baseline[contractId as keyof typeof baseline];
        const before = historical.find((entry) => entry.digest === digest)!;
        const after = current.contracts.find(({ release }) => release.contractId === contractId)!;
        expect(compareContractReleases(before.release, after.release)).toMatchObject({
            consumerCompatible: false,
            requiredBump: "major",
            declaredBump: "major",
        });
    }
});

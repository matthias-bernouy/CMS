import { expect, test } from "bun:test";
import { admitContractRelease } from "@bernouy/ulvia-contracts";
import { compileOfficialFeatures, prepareOfficialRetirements } from "@bernouy/ulvia-provider/build";
import { assertOfficialEvolution } from "../../../src/bootstrap/evolution";
import { prepareOfficialResources } from "../../../src/bootstrap/resources";

test("official generation refuses an insufficient SMTP parent-version bump", async () => {
    const features = await compileOfficialFeatures();
    const current = features.contracts.find(({ release }) => release.contractId === "ulvia/cms.emailer.smtp")!;
    const invalid = await admitContractRelease({ ...current.release, version: "1.1.0" });
    await expect(assertOfficialEvolution([invalid])).rejects.toThrow("Official release evolution refused");
});

test("withdrawn exposures require published retirement metadata before official major releases", async () => {
    const features = await compileOfficialFeatures();
    const current = features.contracts.find(({ release }) => release.contractId === "ulvia/cms.access")!;
    await expect(assertOfficialEvolution([current])).rejects.toThrow("Official release evolution refused");
    const retirements = await prepareOfficialRetirements(features.contracts);
    await assertOfficialEvolution([...retirements, ...features.contracts]);
    const resources = await prepareOfficialResources();
    const manifest = resources.find((resource) => resource.kind === "provider-manifest")!;
    expect(manifest.kind).toBe("provider-manifest");
    if (manifest.kind === "provider-manifest") {
        for (const retirement of retirements) {
            expect(manifest.admission.manifest.implementations.some(({ digest }) => digest === retirement.digest)).toBe(
                false,
            );
        }
    }
    expect(resources.filter((resource) => resource.kind === "contract")).toHaveLength(
        features.contracts.length + retirements.length,
    );
}, 15_000);

test("official generation refuses changing an already recorded coordinate", async () => {
    const features = await compileOfficialFeatures();
    const current = features.contracts.find(({ release }) => release.contractId === "ulvia/cms.events")!;
    const changed = await admitContractRelease({ ...current.release, name: "Different immutable bytes" });
    await expect(assertOfficialEvolution([changed])).rejects.toThrow("Official release changed immutable bytes");
});

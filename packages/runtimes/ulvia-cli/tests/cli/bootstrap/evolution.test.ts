import { expect, test } from "bun:test";
import { admitContractRelease } from "@bernouy/ulvia-sources/language";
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
    // These three API definitions enter a new Source catalogue epoch, not a Contract publication.
    const sourceEpoch = new Set(["ulvia/repository", "ulvia/cms.installations", "ulvia/cms.authoring"]);
    await assertOfficialEvolution(
        [...retirements, ...features.contracts].filter(({ release }) => !sourceEpoch.has(release.contractId)),
    );
    const resources = await prepareOfficialResources();
    expect(resources.filter((resource) => resource.kind === "provider-manifest")).toEqual([]);
    expect(resources.filter((resource) => resource.kind === "contract")).toEqual([]);
    expect(resources.filter((resource) => resource.kind === "source")).toHaveLength(21);
}, 15_000);

test("official generation refuses changing an already recorded coordinate", async () => {
    const features = await compileOfficialFeatures();
    const current = features.contracts.find(({ release }) => release.contractId === "ulvia/cms.events")!;
    const changed = await admitContractRelease({ ...current.release, name: "Different immutable bytes" });
    await expect(assertOfficialEvolution([changed])).rejects.toThrow("Official release changed immutable bytes");
});

import { expect, test } from "bun:test";
import { readHistoricalContracts } from "@bernouy/ulvia-provider/build";
import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";

const previous = [
    ["ulvia/cms.authoring", "1.7.0", "sha256:a29d2198f2b07914107bba2a5a54fa5970059dca5af6adabc01d2a665a0ccc00"],
    ["ulvia/cms.installations", "1.8.0", "sha256:822f7d8d0f467e59b980ced5bd9697ea6d2fb4a08163a57f7c6cd740575ac843"],
    ["ulvia/repository", "1.5.0", "sha256:69f613b8f633ae14d5e20f0eca8d6080b8406eaac86ea4cf4c5fcbda74a6a40f"],
] as const;

test("historical availability diagnostics retain exact bytes and compatible domain additions", async () => {
    const current = {
        contracts: (await readHistoricalContracts()).filter(
            ({ release }) =>
                (
                    ({
                        "ulvia/cms.authoring": "1.8.0",
                        "ulvia/cms.installations": "1.9.0",
                        "ulvia/repository": "1.6.0",
                    }) as Record<string, string>
                )[release.contractId] === release.version,
        ),
    };
    const retained = await readHistoricalContracts();
    for (const [id, version, digest] of previous) {
        const before = retained.find(({ release }) => release.contractId === id && release.version === version)!;
        expect(before.digest).toBe(digest);
        const after = current.contracts.find(({ release }) => release.contractId === id)!;
        expect(compareContractReleases(before.release, after.release)).toMatchObject({
            validEvolution: true,
            consumerCompatible: true,
            requiredBump: "minor",
            declaredBump: "minor",
        });
        expect(after.release.capabilities.map(({ id }) => id)).toEqual(before.release.capabilities.map(({ id }) => id));
        const capabilityId =
            id === "ulvia/cms.authoring"
                ? "publish-collection"
                : id === "ulvia/cms.installations"
                  ? "list-available-collections"
                  : "publication-build-status";
        const oldFailure = before.release.capabilities
            .find(({ id }) => id === capabilityId)!
            .errors.find(({ code }) => code === "CORE_UNAVAILABLE")!;
        const newFailure = after.release.capabilities
            .find(({ id }) => id === capabilityId)!
            .errors.find(({ code }) => code === "CORE_UNAVAILABLE")!;
        expect(JSON.stringify(oldFailure.output)).not.toContain("repositoryFailure");
        expect(JSON.stringify(newFailure.output)).toContain("repositoryFailure");
    }
}, 15_000);

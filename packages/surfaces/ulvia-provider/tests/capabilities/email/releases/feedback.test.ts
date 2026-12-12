import { expect, test } from "bun:test";
import { readHistoricalContracts } from "@bernouy/ulvia-provider/build";
import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";

test("historical feedback contracts preserve their exact predecessors and compatible additions", async () => {
    const current = {
        contracts: (await readHistoricalContracts()).filter(
            ({ release }) =>
                (
                    ({
                        "ulvia/cms.content": "1.4.0",
                        "ulvia/cms.authoring": "1.8.0",
                        "ulvia/cms.installations": "1.9.0",
                    }) as Record<string, string>
                )[release.contractId] === release.version,
        ),
    };
    const retained = await readHistoricalContracts();
    for (const [id, version, digest] of [
        ["ulvia/cms.content", "1.3.0", "sha256:67bbdbb098558cb027bd6b7a737ad5907928d85fd03fe3112918ac2699c44b08"],
        ["ulvia/cms.authoring", "1.6.0", "sha256:954f9220ebd58e0ace663b1407f1a24afed4466d71f8653b8ef0b0972bbf158b"],
        ["ulvia/cms.installations", "1.7.0", "sha256:2551e03e6d8075a0eaf42244f1bce4dba4a24f284b4acd03af007193a46c75c9"],
    ] as const) {
        const before = retained.find(({ release }) => release.contractId === id && release.version === version)!;
        expect(before.digest).toBe(digest);
        const after = current.contracts.find(({ release }) => release.contractId === id)!;
        expect(compareContractReleases(before.release, after.release)).toMatchObject({
            validEvolution: true,
            consumerCompatible: true,
            requiredBump: "minor",
            declaredBump: "minor",
        });
        if (id === "ulvia/cms.content") {
            expect(before.release.capabilities.some(({ id }) => id === "pages.update-indexing")).toBe(false);
            expect(after.release.capabilities.some(({ id }) => id === "pages.update-indexing")).toBe(true);
        }
        if (id === "ulvia/cms.authoring") {
            expect(before.release.capabilities.some(({ id }) => id === "list-publication-operations")).toBe(false);
            expect(after.release.capabilities.some(({ id }) => id === "list-publication-operations")).toBe(true);
        }
    }
});

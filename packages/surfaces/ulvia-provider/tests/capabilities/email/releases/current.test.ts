import { expect, test } from "bun:test";
import {
    compileOfficialFeatures,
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
    expect(manifest.manifest.version).toBe("3.2.0");
    expect(manifest.manifest.implementations).toHaveLength(24);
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

test("the generic Agent identity preserves API definitions while the already admitted CMS identity stays exact", async () => {
    const compiled = await compileOfficialFeatures();
    const current = compiled.contracts.find((item) => item.release.contractId === "ulvia/agents")!;
    const previous = compiled.contracts.find((item) => item.release.contractId === "ulvia/cms.agents")!;
    expect(current.release.version).toBe("2.3.0");
    expect(previous.release.version).toBe("1.1.1");
    expect(previous.digest).toBe("sha256:1c45e2622891d7c4db7376d812fa1ae2cfc09183d43129c5cc4ec292809cb12a");
    expect(
        current.release.capabilities.filter((capability) =>
            previous.release.capabilities.some((old) => old.id === capability.id),
        ),
    ).toEqual([...previous.release.capabilities]);
    expect(current.release.capabilities.map((capability) => capability.id)).toEqual(
        expect.arrayContaining([
            "workspaces.get",
            "workspaces.suspend",
            "workspaces.delete",
            "workspaces.recover",
            "runs.acknowledge",
            "conversations.archive",
            "events.archived",
        ]),
    );
    expect(current.release.capabilities).toHaveLength(22);
    expect(current.release.documentation?.map((row) => row.path)).toEqual(
        expect.arrayContaining(previous.release.documentation?.map((row) => row.path) ?? []),
    );
    expect(current.release.documentation?.find((row) => row.path === "overview.md")?.digest).not.toBe(
        previous.release.documentation?.find((row) => row.path === "overview.md")?.digest,
    );
});

test("operator documentation is independently versioned while its admitted predecessor stays immutable", async () => {
    const compiled = await compileOfficialFeatures();
    const current = compiled.contracts.find(({ release }) => release.contractId === "ulvia/agents.operator")!;
    const historical = (await readHistoricalContracts()).find(
        ({ release }) => release.contractId === "ulvia/agents.operator" && release.version === "1.0.0",
    )!;
    expect(current.release.version).toBe("1.1.1");
    expect(current.release.documentation?.map(({ path }) => path)).toEqual(["diagnostics.md"]);
    expect(current.release.capabilities).toEqual(historical.release.capabilities);
    expect(historical.digest).toBe("sha256:24176d734fbf0f8cc3e70480af2b356aee1da41a0cddb219bfcf6590194186e6");
});

test("pre-review contract pins remain readable with their original bytes", async () => {
    const historical = await readHistoricalContracts();
    for (const [id, version, digest] of [
        ["ulvia/agents", "2.2.0", "sha256:b51cc7dc180aea5fad30b7de53131e8812da99afb681e369979d95a9d80bd8a2"],
        ["ulvia/agents.operator", "1.1.0", "sha256:42ff7aaa7f07b86288a557387403bd3af6af0048862d5998d3dc10407fea5fbc"],
        ["ulvia/llm", "1.1.0", "sha256:80bf0ad466eca35ffaf4a7e9120694bf6efe41dce9fca66c4f53e33372cca577"],
    ] as const) {
        expect(
            String(historical.find(({ release }) => release.contractId === id && release.version === version)?.digest),
        ).toBe(digest);
    }
});

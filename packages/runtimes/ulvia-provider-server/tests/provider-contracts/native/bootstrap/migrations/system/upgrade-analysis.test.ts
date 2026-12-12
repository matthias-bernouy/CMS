import { expect, test } from "bun:test";
import { InMemoryProviderManifestCatalogue } from "@bernouy/repository/providers";
import { InMemoryContractSelectionStore } from "@bernouy/repository/providers/selections";
import { parseProviderInstallation } from "@bernouy/ulvia-sources/execution/installations";
import { repositoryFixture } from "../../../../official/fixture";
import { createCollectionUpgradeAnalysis } from "../../../../../../src/runtime/stores/collections/upgradeAnalysis";

test("collection upgrades validate internal consumers against the executable Source epoch and retain grant refusals", async () => {
    const official = await repositoryFixture();
    const manifests = new InMemoryProviderManifestCatalogue(official.catalogue);
    await manifests.publish(official.manifest);
    const installation = parseProviderInstallation({
        id: "installation:native",
        siteId: "default",
        providerId: official.manifest.manifest.providerId,
        accountId: "instance:test",
        endpoint: "http://ulvia-provider:5103",
        status: "enabled",
        approval: {
            manifestVersion: official.manifest.manifest.version,
            manifestDigest: official.manifest.digest,
            approvedAt: "2026-12-12T10:00:00Z",
            approvedBy: "test:operator",
        },
        providerTokenRef: "${PROVIDER_TOKEN}",
        gatewayTokenRef: "${GATEWAY_TOKEN}",
        configuration: {},
        createdAt: "2026-12-12T10:00:00Z",
        updatedAt: "2026-12-12T10:00:00Z",
    });
    const dependencies = {
        capture: async () => ({
            releases: official.catalogue,
            manifests,
            installations: [installation],
            revision: "stable",
        }),
        isCurrent: async () => true,
    };
    const store = new InMemoryContractSelectionStore(dependencies);
    const pins = official.manifest.manifest.implementations.map(({ contractId, version, digest }) => ({
        siteId: "default",
        contractId,
        version,
        digest,
        installationId: installation.id,
    }));
    await store.replace("default", pins, 0);
    const analysis = createCollectionUpgradeAnalysis("default", store, official.catalogue, dependencies);
    const usage = await analysis.contributors[0]!.snapshot("default");
    const references = usage.references.filter((reference) => reference.type === "capability");
    expect(await analysis.validateCapabilities(references)).toEqual([]);
    await store.replace("default", pins, 1, {
        default: "allow-selected",
        denied: [{ contractId: "ulvia/cms.installations", capabilityId: "list-provider-installations" }],
    });
    expect(await analysis.validateCapabilities(references)).toContainEqual(
        expect.objectContaining({ code: "invalid-capability", message: expect.stringContaining("cannot be denied") }),
    );
}, 30_000);

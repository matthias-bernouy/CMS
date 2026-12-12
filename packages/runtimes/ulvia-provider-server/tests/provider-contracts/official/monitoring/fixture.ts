export async function monitoringUpgradeFixture() {
    const { compileContract } = await import("@bernouy/ulvia-sdk/build");
    const { monitoringFeature } = await import("@bernouy/monitoring/feature");
    const { InMemoryReleaseCatalogue } = await import("@bernouy/repository/contracts/catalogue");
    const { InMemoryProviderManifestCatalogue } = await import("@bernouy/repository/providers");
    const { InMemoryContractSelectionStore } = await import("@bernouy/repository/providers/selections");
    const { admitProviderManifest } = await import("@bernouy/ulvia-sources/execution");
    const { parseProviderInstallation } = await import("@bernouy/ulvia-sources/execution/installations");
    const release = await compileContract(monitoringFeature);
    const releases = new InMemoryReleaseCatalogue();
    await releases.publish(release);
    const manifests = new InMemoryProviderManifestCatalogue(releases);
    const siteId = "default";
    const installed = await Promise.all(
        ["ulvia", "tenant"].map(async (publisherId) => {
            const providerId = `${publisherId}/monitor`;
            const manifest = await admitProviderManifest(
                {
                    kind: "provider-manifest",
                    protocol: "ulvia-provider/v1",
                    schemaDialect: "ulvia-schema/v1",
                    providerId,
                    name: "Monitor",
                    version: "1.0.0",
                    provenance: { publisherId, publishedAt: "2026-09-22T00:00:00Z" },
                    buildVersionRange: ">=1.0.0 <2.0.0",
                    endpoint: {
                        allowedOrigins: ["https://provider.example.com"],
                        defaultOrigin: "https://provider.example.com",
                    },
                    configuration: { type: "object", properties: {}, required: [] },
                    credentialSlots: [],
                    requires: [],
                    implementations: [
                        {
                            contractId: release.release.contractId,
                            version: release.release.version,
                            digest: release.digest,
                            requires: [],
                        },
                    ],
                    dataPolicy: { residency: ["eu"] },
                },
                releases,
            );
            await manifests.publish(manifest);
            return parseProviderInstallation({
                id: `installation:${publisherId}`,
                siteId,
                providerId,
                accountId: "instance:test",
                endpoint: "https://provider.example.com",
                status: "enabled",
                approval: {
                    manifestVersion: "1.0.0",
                    manifestDigest: manifest.digest,
                    approvedAt: "2026-09-24T10:00:00Z",
                    approvedBy: "admin:owner",
                },
                providerTokenRef: "${PROVIDER_TOKEN}",
                gatewayTokenRef: "${GATEWAY_TOKEN}",
                configuration: {},
                createdAt: "2026-09-24T09:00:00Z",
                updatedAt: "2026-09-24T11:00:00Z",
            });
        }),
    );
    const dependencies = {
        capture: async () => ({ releases, manifests, installations: installed, revision: "stable" }),
        isCurrent: async () => true,
    };
    const store = new InMemoryContractSelectionStore(dependencies);
    const pin = {
        siteId,
        contractId: release.release.contractId,
        version: release.release.version,
        digest: release.digest,
        installationId: installed[0]!.id,
    };
    await store.replace(siteId, [pin], 0);
    const analysis = {
        usage: async () => ({
            complete: true,
            revision: "stable",
            unknown: [],
            requirements: [
                {
                    contractId: pin.contractId,
                    capabilityId: "metrics.append",
                    versionRange: "^1.0.0",
                    scope: "runtime" as const,
                    location: "internal:edge-provider/metrics",
                },
            ],
        }),
        served: async () => ({ available: true, revision: "stable" }),
    };
    return { store, dependencies, pin, foreign: [{ ...pin, installationId: installed[1]!.id }], analysis };
}

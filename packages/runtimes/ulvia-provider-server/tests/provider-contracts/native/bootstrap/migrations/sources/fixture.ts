import predecessorAssets from "./predecessor-assets.json";
import predecessorManifest from "./predecessor-manifest.json";
import { readHistoricalContracts } from "@bernouy/ulvia-provider/build";
import reviewed from "../../../../../../src/maintenance/system/reviewed.json";
import type { MongoClient } from "mongodb";
import { publishContractSet } from "@bernouy/repository/contracts/catalogue";
import { admitProviderManifest } from "@bernouy/ulvia-sources/execution";
import { repositoryFixture } from "../../../../official/fixture";
import { loadSystemArtifacts } from "../../../../../../src/runtime/instances/system/artifacts";
import { migrationStores } from "../../../../../../src/maintenance/forms/stores";
import { MongoProviderInstanceRegistry } from "../../../../../../src/runtime/instances/MongoProviderInstanceRegistry";
import { instanceDatabaseName } from "../../../../../../src/runtime/stores/storageRoots";

export async function sourceMigrationFixture(mongo: MongoClient, index: number) {
    const bootstrap = await repositoryFixture();
    const artifacts = await loadSystemArtifacts(bootstrap.providers);
    const key = crypto.randomUUID().replaceAll("-", "");
    const db = mongo.db(instanceDatabaseName(key));
    const stores = migrationStores(db);
    const predecessor = reviewed.at(-1)!;
    const history = await readHistoricalContracts();
    const oldApis = bootstrap.contracts.map((api) => {
        const pin = predecessor.contracts.find(({ contractId }) => contractId === api.release.contractId);
        const previous = pin && pin.digest !== api.digest ? history.find(({ digest }) => digest === pin.digest)! : api;
        if (previous.digest === api.digest) {
            return api;
        }
        // Exact asset bytes captured from the native 44a020a7 predecessor, independently of current docs.
        const assets = predecessorAssets[previous.digest as keyof typeof predecessorAssets];
        if (!assets) {
            throw new Error("Missing exact predecessor fixture assets");
        }
        const decode = (rows: readonly { id: string; base64: string }[]) =>
            rows.map(({ id, base64 }) => ({ id, bytes: new Blob([Buffer.from(base64, "base64")]) }));
        return {
            ...previous,
            documentationAssets: decode(assets.documentationAssets),
            fixtureAssets: decode(assets.fixtureAssets),
        };
    });
    await publishContractSet(stores.releases, oldApis);
    const manifest = await admitProviderManifest(predecessorManifest, stores.releases);
    if (manifest.digest !== predecessor.manifest.digest) {
        throw new Error("Fixture must retain the exact 44a020a7 development host digest");
    }
    await stores.manifests.publish(manifest);
    await stores.installations.init();
    const id = `instance:${crypto.randomUUID()}`;
    const pins = manifest.manifest.implementations
        .map(({ contractId, version, digest }) => ({ contractId, version, digest }))
        .filter(
            ({ contractId }) =>
                !["ulvia/cluster.logs", "ulvia/provider.routing", "ulvia/provider.tls"].includes(contractId) &&
                (index === 0 || contractId !== "ulvia/cms.hosting") &&
                (index < 2 || contractId !== "ulvia/repository"),
        );
    const registry = new MongoProviderInstanceRegistry(mongo.db());
    await registry.init();
    const instance = await registry.create({
        id,
        idempotencyKey: key,
        idempotencyFingerprint: key,
        creationAuthority: { kind: "operator" },
        storageKey: key,
        label: `Demo ${index}`,
        cmsUrl: `https://demo-${index}.example`,
        gatewayUrl: `https://demo-${index}.example`,
        repository: { url: "https://repo.ulvia.fr", configured: true },
        status: index === 4 ? "disabled" : "ready",
        systemPlan: {
            manifest: {
                providerId: manifest.manifest.providerId,
                version: manifest.manifest.version,
                digest: manifest.digest,
            },
            contracts: pins,
        },
    });
    const endpoint = "http://ulvia-provider:5103";
    const report = {
        protocol: "ulvia-provider/v1",
        providerId: manifest.manifest.providerId,
        instanceId: id,
        account: { id, label: instance.label },
        buildVersion: "1.0.0",
        manifest: { version: manifest.manifest.version, digest: manifest.digest },
        implementations: pins.map((pin) => ({ ...pin, status: "ready" })),
    };
    const approved = await stores.installations.approve({
        candidate: {
            id: `installation:demo-${index}`,
            siteId: "default",
            providerId: manifest.manifest.providerId,
            accountId: id,
            endpoint,
            manifestVersion: manifest.manifest.version,
            manifestDigest: manifest.digest,
            providerTokenRef: "${PROVIDER_TOKEN}",
            gatewayTokenRef: "${GATEWAY_TOKEN}",
            configuration: {},
        },
        report,
        preparedAt: new Date().toISOString(),
        approvedBy: "test:operator",
    });
    await stores.installations.recordObservation(
        { siteId: "default", installationId: approved.installation.id },
        approved.revision,
        report,
    );
    await stores.selections.replace(
        "default",
        pins
            .filter(({ contractId }) => contractId !== "ulvia/cms.forms")
            .map((pin) => ({ ...pin, siteId: "default", installationId: approved.installation.id })),
        0,
    );
    return {
        bootstrap,
        artifacts,
        db,
        stores,
        registry,
        instance,
        endpoint,
        async close() {
            await db.dropDatabase();
            await mongo.db().collection("ulvia_provider_instances").deleteOne({ id });
        },
    };
}

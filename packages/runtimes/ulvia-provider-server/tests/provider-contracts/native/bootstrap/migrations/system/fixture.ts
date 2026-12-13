import type { MongoClient } from "mongodb";
import { verifyStoredContractReleaseJson } from "@bernouy/ulvia-sources/language";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import { admitProviderManifestJson } from "@bernouy/ulvia-sources/execution";
import { compileOfficialFeatures, readHistoricalContracts } from "@bernouy/ulvia-provider/build";
import { repositoryFixture } from "../../../../official/fixture";
import { migrationStores } from "../../../../../../src/maintenance/forms/stores";
import { loadSystemArtifacts } from "../../../../../../src/runtime/instances/system/artifacts";
import { MongoProviderInstanceRegistry } from "../../../../../../src/runtime/instances/MongoProviderInstanceRegistry";
import { instanceDatabaseName } from "../../../../../../src/runtime/stores/storageRoots";
import { createHash } from "node:crypto";
import snapshots from "./snapshots.json";

/** Restore verified historical metadata as a fixture; native upgrade tests retain the actual source assets. */
export async function systemFixture(mongo: MongoClient, version: "1.15.0" | "2.0.0" | "2.0.1" | "2.3.0") {
    const bootstrap = await repositoryFixture();
    const artifacts = await loadSystemArtifacts(bootstrap.providers);
    const raw = snapshots.manifests.find((value) => JSON.parse(value).version === version)!;
    const document = JSON.parse(raw);
    const smtp = await verifyStoredContractReleaseJson(
        snapshots.smtp126,
        `sha256:${createHash("sha256").update(snapshots.smtp126).digest("hex")}`,
    );
    const installations = await verifyStoredContractReleaseJson(
        snapshots.installations126,
        "sha256:0a6fe357dce28bb8c786991549d3cbbd874e0899d6cfa6bcf1de7d63e6be4463",
    );
    const pool = [
        ...(await readHistoricalContracts()),
        ...(await compileOfficialFeatures()).contracts,
        smtp,
        installations,
    ];
    const key = crypto.randomUUID().replaceAll("-", "");
    const db = mongo.db(instanceDatabaseName(key));
    const stores = migrationStores(db);
    const needed = new Map<string, AdmittedContractRelease>();
    const add = (digest: string) => {
        if (needed.has(digest)) {
            return;
        }
        const admission = pool.find((entry) => entry.digest === digest);
        if (!admission) {
            throw new Error(`Missing historical fixture release ${digest}`);
        }
        needed.set(digest, admission);
        if (admission.release.extends) {
            add(admission.release.extends.digest);
        }
    };
    for (const claim of document.implementations) {
        add(claim.digest);
    }
    for (const admission of needed.values()) {
        const { documentationAssets: _docs, fixtureAssets: _fixtures, ...metadata } = admission;
        await db
            .collection<{ _id: string; admission: typeof metadata }>("cms_contract_artifacts")
            .insertOne({ _id: admission.digest, admission: metadata });
        await db
            .collection<{
                _id: string;
                publisherId: string;
                revision: number;
                versions: { version: string; digest: string; publishedAt: string }[];
            }>("cms_contract_heads")
            .insertOne({
                _id: admission.release.contractId,
                publisherId: admission.release.publisherId,
                revision: 1,
                versions: [
                    {
                        version: admission.release.version,
                        digest: admission.digest,
                        publishedAt: new Date(0).toISOString(),
                    },
                ],
            });
    }
    const old = await admitProviderManifestJson(raw, stores.releases);
    await stores.manifests.publish(old);
    const registry = new MongoProviderInstanceRegistry(mongo.db());
    await registry.init();
    const pins = old.manifest.implementations
        .filter(
            (pin) =>
                ![
                    "ulvia/cluster.logs",
                    "ulvia/agents.operator",
                    "ulvia/provider.routing",
                    "ulvia/provider.tls",
                    "ulvia/cms.hosting",
                ].includes(pin.contractId),
        )
        .map(({ contractId, version, digest }) => ({ contractId, version, digest }));
    const id = `instance:${crypto.randomUUID()}`;
    const instance = await registry.create({
        id,
        idempotencyKey: key,
        idempotencyFingerprint: key,
        creationAuthority: { kind: "operator" },
        storageKey: key,
        label: "System upgrade fixture",
        cmsUrl: "https://system.fixture.example",
        gatewayUrl: "https://system.fixture.example",
        repository: { url: "https://repo.ulvia.fr", configured: true },
        status: "ready",
        systemPlan: {
            manifest: { providerId: old.manifest.providerId, version: old.manifest.version, digest: old.digest },
            contracts: pins,
        },
    });
    const endpoint = "http://ulvia-provider:5103";
    const report = {
        protocol: "ulvia-provider/v1",
        providerId: old.manifest.providerId,
        instanceId: id,
        account: { id, label: instance.label },
        buildVersion: "1.0.0",
        manifest: { version: old.manifest.version, digest: old.digest },
        implementations: pins.map((pin) => ({ ...pin, status: "ready" })),
    };
    const approved = await stores.installations.approve({
        candidate: {
            id: "installation:native",
            siteId: "default",
            providerId: old.manifest.providerId,
            accountId: id,
            endpoint,
            manifestVersion: old.manifest.version,
            manifestDigest: old.digest,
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
    const selected = await stores.selections.replace(
        "default",
        pins.map((pin) => ({ ...pin, siteId: "default", installationId: approved.installation.id })),
        0,
    );
    return {
        bootstrap,
        artifacts,
        registry,
        instance,
        db,
        stores,
        endpoint,
        selected,
        old,
        close: async () => {
            await db.dropDatabase();
            await mongo.db().collection("ulvia_provider_instances").deleteOne({ id });
        },
    };
}

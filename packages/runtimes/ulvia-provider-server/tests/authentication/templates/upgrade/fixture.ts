import { admitProviderManifest } from "@bernouy/ulvia-sources/execution";
import { readHistoricalContracts } from "@bernouy/ulvia-provider/build";
import type { ProviderInstanceRecord } from "@bernouy/ulvia-provider";
import { repositoryFixture } from "../../../provider-contracts/official/fixture";
import { SystemBootstrap } from "../../../../src/runtime/instances/system/execution/SystemBootstrap";
import { ProviderExecutionSupport } from "../../../../src/runtime/instances/system/execution/validation/support";
import type { reviewSystemUpgrade } from "../../../../src/runtime/instances/system/execution/upgrades";
import previousManifest from "./primary-provider-1.9.0.json";

/** Archived pre-Templates/Forms state; reading it grants no implementation support. */
export async function previousInstance(control = false) {
    const resources = await repositoryFixture();
    const retained = await readHistoricalContracts();
    const historical = new Map<string, (typeof retained)[number]>();
    const pending = [...previousManifest.implementations];
    while (pending.length) {
        const pin = pending.shift()!;
        if (historical.has(pin.digest)) {
            continue;
        }
        const contract = retained.find(
            (entry) =>
                entry.digest === pin.digest &&
                entry.release.contractId === pin.contractId &&
                entry.release.version === pin.version,
        );
        if (!contract) {
            throw new Error(`Missing exact archived contract: ${pin.contractId}@${pin.version}`);
        }
        historical.set(pin.digest, contract);
        if (contract.release.extends) {
            pending.push({ ...pin, ...contract.release.extends });
        }
    }
    const catalogue = {
        get: async (id: string, version: string) => {
            const pin = previousManifest.implementations.find(
                (item) => item.contractId === id && item.version === version,
            );
            const previous = retained.find(
                (item) =>
                    item.release.contractId === id && item.release.version === version && item.digest === pin?.digest,
            );
            return previous
                ? { admission: previous, publishedAt: "2026-11-20T00:00:00Z" }
                : [...historical.values()].find(
                        (entry) => entry.release.contractId === id && entry.release.version === version,
                    )
                  ? {
                        admission: [...historical.values()].find(
                            (entry) => entry.release.contractId === id && entry.release.version === version,
                        )!,
                        publishedAt: "2026-11-20T00:00:00Z",
                    }
                  : resources.catalogue.get(id, version);
        },
        list: async (id: string) => [
            ...new Map(
                [
                    ...(await resources.catalogue.list(id)),
                    ...[...historical.values()]
                        .filter((entry) => entry.release.contractId === id)
                        .map((admission) => ({ admission, publishedAt: "2026-11-20T00:00:00Z" })),
                ].map((entry) => [entry.admission.digest, entry]),
            ).values(),
        ],
    };
    const admission = await admitProviderManifest(previousManifest, catalogue);
    const system = new SystemBootstrap(resources);
    const ordinary = await (control ? system.control() : system.current());
    const ids = new Set(ordinary.contracts.map(({ contractId }) => contractId));
    const pins = admission.manifest.implementations
        .filter(({ contractId }) => ids.has(contractId))
        .map(({ contractId, version, digest }) => ({ contractId, version, digest }));
    const instance: ProviderInstanceRecord = {
        id: "instance:previous",
        idempotencyKey: "previous",
        idempotencyFingerprint: "previous",
        creationAuthority: { kind: "operator" },
        storageKey: "previous",
        label: "Previous",
        cmsUrl: "https://previous.example",
        gatewayUrl: "http://edge:3000",
        status: "ready",
        revision: 1,
        repository: { url: "https://custom.example", configured: true },
        createdAt: "2026-11-20T00:00:00Z",
        updatedAt: "2026-11-20T00:00:00Z",
    };
    const coordinate = { version: admission.manifest.version, digest: admission.digest };
    const installed = {
        installation: {
            id: "installation:own",
            providerId: admission.manifest.providerId,
            accountId: instance.id,
            endpoint: "http://127.0.0.1:5103",
            approval: { manifestVersion: coordinate.version, manifestDigest: coordinate.digest },
        },
        observation: {
            report: {
                protocol: "ulvia-provider/v1",
                providerId: admission.manifest.providerId,
                instanceId: instance.id,
                account: { id: instance.id, label: instance.label },
                buildVersion: "1.0.0",
                manifest: coordinate,
                implementations: pins.map((pin) => ({ ...pin, status: "ready" })),
            },
        },
    };
    const stores = {
        releases: catalogue,
        manifests: { get: async () => ({ admission }) },
        installations: { list: async () => [installed] },
        selections: {
            get: async () => ({
                plan: { selections: pins.map((pin) => ({ ...pin, installationId: installed.installation.id })) },
            }),
        },
    } as unknown as Parameters<typeof reviewSystemUpgrade>[2];
    const source = { manifest: { providerId: admission.manifest.providerId, ...coordinate }, contracts: pins };
    return { instance, stores, system, installed, source, support: new ProviderExecutionSupport(), resources };
}

import type { ProviderManagementGateway } from "./types";
import { resolveContractLineage } from "@bernouy/ulvia-sources/language";

/** Pin one contract release to one approved provider account. */
export async function activateProviderContract(
    gateway: ProviderManagementGateway,
    input: { installationId: string; contractId: string; version: string; digest: string },
    assertSelections?: (
        selections: readonly { installationId: string; contractId: string; version: string; digest: string }[],
    ) => Promise<void>,
) {
    const installed = await gateway.installations.get({ siteId: gateway.siteId, installationId: input.installationId });
    if (!installed || installed.installation.status !== "enabled") {
        throw new TypeError("Enabled provider installation not found");
    }
    const { providerId, approval } = installed.installation;
    const manifest = await gateway.manifests.get(providerId, approval.manifestVersion);
    const implementation = manifest?.admission.manifest.implementations.find(
        (item) =>
            item.contractId === input.contractId && item.version === input.version && item.digest === input.digest,
    );
    if (!manifest || manifest.admission.digest !== approval.manifestDigest || !implementation) {
        throw new TypeError("Contract release is not approved for this provider");
    }
    const observed = installed.observation?.report.implementations.some(
        (item) =>
            item.contractId === input.contractId &&
            item.version === input.version &&
            item.digest === input.digest &&
            item.status === "ready",
    );
    if (!observed) {
        throw new TypeError("Provider has not reported this contract release as ready");
    }
    const release = await gateway.releases.get(input.contractId, input.version);
    if (!release || release.admission.digest !== input.digest) {
        throw new TypeError("Contract release must be imported before selection");
    }
    const existing = await gateway.selections.get(gateway.siteId);
    const replacedContractIds = new Set(
        (await resolveContractLineage(gateway.releases, release.admission.release)).map(({ contractId }) => contractId),
    );
    const retained = [];
    for (const selection of existing?.plan.selections ?? []) {
        const selectedRelease = await gateway.releases.get(selection.contractId, selection.version);
        if (!selectedRelease || selectedRelease.admission.digest !== selection.digest) {
            throw new Error("Existing selected contract release is unavailable");
        }
        const overlaps = (await resolveContractLineage(gateway.releases, selectedRelease.admission.release)).some(
            ({ contractId }) => replacedContractIds.has(contractId),
        );
        if (!overlaps) {
            retained.push(selection);
        }
    }
    const selections = [...retained, { siteId: gateway.siteId, ...input }];
    await assertSelections?.(selections);
    const result = await gateway.selections.replace(gateway.siteId, selections, existing?.revision ?? 0);
    return { revision: result.revision, selected: result.plan.selections };
}

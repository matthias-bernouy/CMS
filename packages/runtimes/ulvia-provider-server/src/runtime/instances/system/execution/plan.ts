import { assertInstalledSources } from "./validation/sources";
import { resolveContract } from "@bernouy/ulvia-sources/language";
import type { SystemInstallationPlan } from "@bernouy/ulvia-provider";
import type { ProviderStores } from "../../../stores/providerStores";
import type { ProviderExecutionSupport } from "./validation/support";
export async function readStoredPlan(
    plan: SystemInstallationPlan,
    stores: Pick<ProviderStores, "sourceReleases" | "releases" | "manifests">,
    support: ProviderExecutionSupport,
) {
    await assertInstalledSources(plan, stores.sourceReleases, support);
    const manifest = await stores.manifests.get(plan.manifest.providerId, plan.manifest.version);
    if (
        !manifest ||
        manifest.admission.digest !== plan.manifest.digest ||
        plan.manifest.providerId !== support.providerId
    ) {
        throw new Error("Exact admitted system manifest is unavailable");
    }
    return Promise.all(
        plan.contracts.map(async (pin) => {
            if (["ulvia/cluster.logs", "ulvia/agents.operator"].includes(pin.contractId)) {
                throw new Error("A CMS instance cannot install cluster operator logs");
            }
            support.assert(pin, "system installation");
            if (
                !manifest.admission.manifest.implementations.some(
                    (claim) =>
                        claim.contractId === pin.contractId &&
                        claim.version === pin.version &&
                        claim.digest === pin.digest,
                )
            ) {
                throw new Error("System plan is outside the admitted manifest");
            }
            const stored = await stores.releases.get(pin.contractId, pin.version);
            if (!stored || stored.admission.digest !== pin.digest) {
                throw new Error("Exact admitted system contract is unavailable");
            }
            return resolveContract(stores.releases, stored.admission);
        }),
    );
}

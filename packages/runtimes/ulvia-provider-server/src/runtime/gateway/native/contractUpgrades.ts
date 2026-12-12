import { ContractUpgradeService } from "@bernouy/repository/providers/selections";
import type { ContractUpgradeAnalysis, ContractSelectionStore } from "@bernouy/repository/providers/selections";
import { parseContractSelections } from "@bernouy/ulvia-sources/execution/selections";
import type { ContractSelectionDependencySource } from "@bernouy/ulvia-sources/execution/selections";
import type { SiteUpgradeStorage } from "@bernouy/repository/upgrades";

export function createNativeContractUpgrades(
    store: ContractSelectionStore,
    dependencies: ContractSelectionDependencySource,
    storage: SiteUpgradeStorage,
    analysis: Omit<ContractUpgradeAnalysis, "protectedContracts">,
) {
    const protectedContracts = ["ulvia/cms.installations", "ulvia/cms.hosting", "ulvia/cms.monitoring"];
    const guarded: ContractSelectionStore = {
        get: (siteId) => store.get(siteId),
        replace: async (siteId, input, revision, grants) => {
            const selections = parseContractSelections(input);
            const current = await store.get(siteId);
            for (const id of protectedContracts) {
                const old = current?.plan.selections.find(({ contractId }) => contractId === id);
                const target = selections.find(({ contractId }) => contractId === id);
                if (
                    old &&
                    (!target ||
                        old.installationId !== target.installationId ||
                        old.version !== target.version ||
                        old.digest !== target.digest)
                ) {
                    throw Object.assign(
                        new Error("Native selections require an explicit Provider profile transition"),
                        {
                            status: 409,
                            code: "native_selection_protected",
                        },
                    );
                }
            }
            return store.replace(siteId, selections, revision, grants);
        },
    };
    return new ContractUpgradeService(guarded, dependencies, storage, {
        ...analysis,
        protectedContracts,
    });
}

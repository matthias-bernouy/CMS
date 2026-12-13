import type { ExecutionPlan } from "../instances/system/execution/validation/support";
import type { ProviderManagement } from "@bernouy/repository/providers/management";
import type { ProviderInstanceRecord, UlviaProviderManagement } from "@bernouy/ulvia-provider";

const CONTROL_CONTRACT_ID = "ulvia/cms.installations";

export function createProtectedProviderManagement(
    management: ProviderManagement,
    instance: ProviderInstanceRecord,
    plan: ExecutionPlan,
): UlviaProviderManagement {
    const controlInstallation = async () => {
        const state = await management.list();
        const installation = state.installations.find(
            (candidate) => candidate.providerId === plan.manifest.providerId && candidate.accountId === instance.id,
        );
        if (!installation) {
            throw policyError("control_installation_missing");
        }
        return installation;
    };
    const assertSelections = async (input: Parameters<UlviaProviderManagement["replaceSelections"]>[0]) => {
        if (
            input.selections.some(({ contractId }) =>
                ["ulvia/cluster.logs", "ulvia/agents.operator"].includes(contractId),
            )
        ) {
            throw policyError("cluster_logs_operator_only");
        }
        const control = await controlInstallation();
        const contract = plan.contracts.find((candidate) => candidate.contractId === CONTROL_CONTRACT_ID);
        if (!contract) {
            throw policyError("control_contract_missing");
        }
        const selection = input.selections.find((candidate) => candidate.contractId === CONTROL_CONTRACT_ID);
        if (
            !selection ||
            selection.installationId !== control.id ||
            selection.version !== contract.version ||
            selection.digest !== contract.digest
        ) {
            throw policyError("control_selection_protected");
        }
        for (const [contractId, code] of [
            ["ulvia/cms.hosting", "hosting_selection_protected"],
            ["ulvia/cms.monitoring", "monitoring_selection_protected"],
        ] as const) {
            const required = plan.contracts.find((pin) => pin.contractId === contractId);
            if (
                required &&
                !input.selections.some(
                    (selection) =>
                        selection.contractId === contractId &&
                        selection.installationId === control.id &&
                        selection.version === required.version &&
                        selection.digest === required.digest,
                )
            ) {
                throw policyError(code);
            }
        }
        if (!input.selections.some(({ contractId }) => contractId === "ulvia/cms.observability")) {
            throw policyError("observability_selection_protected");
        }
    };
    return {
        selectContract: (input) =>
            management.selectContract(input, (selections) => assertSelections({ expectedRevision: 0, selections })),
        replaceSelections: async (input) => {
            await assertSelections(input);
            return management.replaceSelections(input);
        },
        setStatus: async (input) => {
            const control = await controlInstallation();
            if (input.installationId === control.id) {
                throw policyError("control_installation_protected");
            }
            return management.setStatus(input);
        },
    };
}

function policyError(code: string): Error & { code: string } {
    return Object.assign(new Error(code), { code });
}

import { parseContractSelections } from "@bernouy/ulvia-sources/execution/selections";
import type { ContractSelectionStore } from "repository/providers/selections/interfaces/ContractSelectionStore";
import type {
    ContractSelectionDependencySource,
    CapabilityGrantPolicy,
} from "@bernouy/ulvia-sources/execution/selections";
import { refuseUninstallation, uninstallationAttempt } from "repository/site-upgrades/validation";
import type { ContractUpgradePlan } from "../../interfaces/ContractUpgrade";
import type { ContractUpgradeAnalysis } from "../../interfaces/ContractUpgrade";
import type { ContractSelection } from "@bernouy/ulvia-sources/execution/selections";
import type { SiteUpgradeStorage, SiteUpgradeIntent } from "repository/site-upgrades/interfaces";
import { catalogueRevision } from "@bernouy/ulvia-sources/language/protocol";
import { runSiteUpgrade } from "repository/site-upgrades/run";
import { prepareContractUpgrade } from "./plan";

type ContractUpgradePayload = Readonly<{ selections: readonly ContractSelection[]; grants: CapabilityGrantPolicy }>;

export class ContractUpgradeService {
    constructor(
        private readonly store: ContractSelectionStore,
        private readonly dependencies: ContractSelectionDependencySource,
        private readonly storage: SiteUpgradeStorage,
        private readonly analysis: ContractUpgradeAnalysis,
    ) {}
    plan(siteId: string, selections: unknown, grants?: CapabilityGrantPolicy) {
        return prepareContractUpgrade(siteId, selections, grants, this.store, this.dependencies, this.analysis);
    }
    async apply(siteId: string, selections: unknown, grants: CapabilityGrantPolicy | undefined, planDigest: string) {
        const id = await catalogueRevision({ siteId, kind: "contracts", planDigest });
        const existing = await this.storage.get<ContractUpgradePayload>(siteId, id, "contracts");
        if (existing) {
            if (
                (await catalogueRevision(parseContractSelections(selections))) !==
                    (await catalogueRevision(existing.payload.selections)) ||
                (grants !== undefined &&
                    (await catalogueRevision(grants)) !== (await catalogueRevision(existing.payload.grants)))
            ) {
                throw conflict("Upgrade retry changed its reviewed targets or grants");
            }
            return this.run(existing);
        }
        const plan = await this.plan(siteId, selections, grants);
        if (plan.status !== "applicable" || plan.planDigest !== planDigest) {
            throw conflict("The contract upgrade plan is stale, blocked or incomplete");
        }
        return this.applyPlan(plan, id);
    }
    async uninstall(siteId: string, contractId: string, expectedRevision: number) {
        const { id, intent: existing } = await uninstallationAttempt<ContractUpgradePayload>(
            this.storage,
            siteId,
            await catalogueRevision({ siteId, contractId, expectedRevision, action: "uninstall" }),
            "contracts",
        );
        if (existing) {
            return this.run(existing);
        }
        const current = await this.store.get(siteId);
        if ((current?.revision ?? 0) !== expectedRevision) {
            throw conflict("Contract selection revision changed");
        }
        if (!current?.plan.selections.some((selection) => selection.contractId === contractId)) {
            throw Object.assign(new Error("Contract is not installed"), { status: 404 });
        }
        const plan = await this.plan(
            siteId,
            current.plan.selections.filter((selection) => selection.contractId !== contractId),
            { ...current.grants, denied: current.grants.denied.filter((entry) => entry.contractId !== contractId) },
        );
        if (plan.expectedRevision !== expectedRevision) {
            throw conflict("Contract selection revision changed");
        }
        if (plan.status !== "applicable") {
            refuseUninstallation(plan.issues);
        }
        return this.applyPlan(plan, id);
    }
    private async applyPlan(plan: ContractUpgradePlan, id: string) {
        const siteId = plan.siteId;
        const current = await this.store.get(siteId);
        if ((current?.revision ?? 0) !== plan.expectedRevision) {
            throw conflict("Contract selection revision changed");
        }
        const intent = await this.storage.begin({
            id,
            kind: "contracts",
            siteId,
            planDigest: plan.planDigest,
            expectedRevision: plan.expectedRevision,
            sourceStateDigest: await stateDigest(current),
            targetStateDigest: await catalogueRevision({
                revision: plan.expectedRevision + 1,
                selections: plan.selections,
                grants: plan.grants,
            }),
            payload: { selections: plan.selections, grants: plan.grants },
            status: "prepared",
            createdAt: new Date().toISOString(),
        });
        return this.run(intent);
    }
    get(siteId: string, id: string) {
        return this.storage.get<ContractUpgradePayload>(siteId, id, "contracts");
    }
    async resume(siteId: string, id: string) {
        const intent = await this.storage.get<ContractUpgradePayload>(siteId, id, "contracts");
        if (!intent) {
            throw Object.assign(new Error("Contract upgrade not found"), { status: 404 });
        }
        return this.run(intent);
    }
    private run(intent: SiteUpgradeIntent<ContractUpgradePayload>) {
        return runSiteUpgrade(this.storage, intent, {
            validatePrepared: async (current) => {
                const plan = await this.plan(current.siteId, current.payload.selections, current.payload.grants);
                return plan.status === "applicable" && plan.planDigest === current.planDigest;
            },
            stateDigest: async () => stateDigest(await this.store.get(intent.siteId)),
            commit: async (current, assertLease) => {
                await assertLease();
                return this.store.replace(
                    current.siteId,
                    current.payload.selections,
                    current.expectedRevision,
                    current.payload.grants,
                );
            },
        });
    }
}
async function stateDigest(current: Awaited<ReturnType<ContractSelectionStore["get"]>>) {
    return catalogueRevision({
        revision: current?.revision ?? 0,
        selections: current?.plan.selections ?? [],
        grants: current?.grants ?? { default: "allow-selected", denied: [] },
    });
}
function conflict(message: string): Error {
    return Object.assign(new Error(message), { status: 409, code: "revision_conflict" });
}

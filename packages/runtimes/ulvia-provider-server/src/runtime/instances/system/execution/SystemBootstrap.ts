import { systemUpgradePlan } from "./upgradePlan";
import type { SystemInstallationPlan, SystemInstallationSource } from "@bernouy/ulvia-provider";
import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { loadSystemArtifacts, type LoadedSystemArtifacts } from "../artifacts";
import type { OfficialBootstrapSources } from "../bootstrap";

/** One admitted image snapshot. Provisioning records retain exact pins for recovery. */
export class SystemBootstrap implements SystemInstallationSource {
    private pending?: Promise<LoadedSystemArtifacts>;
    constructor(private readonly sources: OfficialBootstrapSources) {}
    async sourceInventory() {
        return (await this.artifacts()).sources;
    }
    async available(): Promise<SystemInstallationPlan> {
        return (await this.artifacts()).plan;
    }
    async current(): Promise<SystemInstallationPlan> {
        const { plan } = await this.artifacts();
        return subset(
            plan,
            plan.contracts.filter(
                ({ contractId }) =>
                    contractId !== "ulvia/repository" &&
                    contractId !== "ulvia/cms.hosting" &&
                    contractId !== "ulvia/provider.routing" &&
                    contractId !== "ulvia/provider.tls" &&
                    contractId !== "ulvia/cluster.logs",
            ),
        );
    }
    async control(): Promise<SystemInstallationPlan> {
        const { plan } = await this.artifacts();
        return subset(
            plan,
            plan.contracts.filter(
                ({ contractId }) =>
                    contractId !== "ulvia/repository" &&
                    contractId !== "ulvia/provider.routing" &&
                    contractId !== "ulvia/provider.tls" &&
                    contractId !== "ulvia/cluster.logs",
            ),
        );
    }
    async routing(): Promise<SystemInstallationPlan> {
        const { plan } = await this.artifacts();
        return subset(
            plan,
            plan.contracts.filter(({ contractId }) => contractId === "ulvia/provider.routing"),
        );
    }
    async tls(): Promise<SystemInstallationPlan> {
        const { plan } = await this.artifacts();
        return subset(
            plan,
            plan.contracts.filter(({ contractId }) => contractId === "ulvia/provider.tls"),
        );
    }
    async clusterLogs(): Promise<SystemInstallationPlan> {
        const { plan } = await this.artifacts();
        return subset(
            plan,
            plan.contracts.filter(({ contractId }) => contractId === "ulvia/cluster.logs"),
        );
    }
    async upgrade(source: SystemInstallationPlan): Promise<SystemInstallationPlan> {
        return systemUpgradePlan(source, await this.artifacts());
    }
    async contracts(plan: SystemInstallationPlan) {
        const artifacts = await this.artifacts();
        if (artifacts.plan.manifest.digest !== plan.manifest.digest) {
            throw new Error("Provider image does not retain this unfinished system installation’s manifest");
        }
        return plan.contracts.map((pin) => {
            const contract = artifacts.contracts.find(
                ({ release, digest }) =>
                    release.contractId === pin.contractId && release.version === pin.version && digest === pin.digest,
            );
            if (!contract) {
                throw new Error("Provider image does not retain an unfinished system contract");
            }
            return contract;
        });
    }
    private artifacts() {
        if (!this.pending) {
            const pending = loadSystemArtifacts(this.sources.providers);
            this.pending = pending;
            void pending.catch(() => {
                if (this.pending === pending) {
                    this.pending = undefined;
                }
            });
        }
        return this.pending;
    }
}

function subset(plan: SystemInstallationPlan, contracts: SystemInstallationPlan["contracts"]): SystemInstallationPlan {
    const ids = new Set(contracts.map(({ contractId }) => contractId));
    return deepFreeze({ ...plan, contracts, sources: plan.sources?.filter(({ sourceId }) => ids.has(sourceId)) });
}

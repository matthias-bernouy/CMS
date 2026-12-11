import type { CollectionRelease } from "../../../interfaces/CollectionRelease";
import { runSiteUpgrade } from "repository/site-upgrades/run";
import { siteUsageInventory } from "../usage/inventory";
import { CollectionUpgradePlanError } from "./CollectionUpgradePlanError";
import type { ContentRepository } from "@bernouy/content";
import type { CollectionStore } from "../../core/CollectionStore";
import type {
    CollectionUpgradeTarget,
    CollectionUpgradePlan,
} from "repository/collections/installations/upgrades/interfaces";
import type {
    UpgradeIntent,
    CollectionUpgradePayload,
} from "repository/collections/installations/upgrades/storage/interfaces";
import type { SiteUpgradeStorage } from "repository/site-upgrades/interfaces";
import {
    prepareCollectionUpgrade,
    type CollectionUpgradeAnalysis,
} from "repository/collections/installations/upgrades/planning/plan";
import { usageDigest } from "../usage/snapshot";
import { issueUpgradePermit } from "./permit";
import { uninstallCollection } from "./uninstall";

export class CollectionUpgradeService {
    constructor(
        private readonly repository: ContentRepository,
        private readonly collections: CollectionStore,
        readonly storage: SiteUpgradeStorage,
        private readonly analysis: CollectionUpgradeAnalysis,
        private readonly onCommitted: (siteId: string) => Promise<void> = async () => {},
    ) {}
    inventory(siteId: string) {
        return siteUsageInventory(
            this.repository,
            this.collections,
            siteId,
            this.analysis.contributors,
            this.analysis.requiredConsumers,
        );
    }
    uninstall(siteId: string, collectionId: string, expectedRevision: number) {
        return uninstallCollection(
            this.collections,
            this.storage,
            () => this.inventory(siteId),
            siteId,
            collectionId,
            expectedRevision,
            () => this.onCommitted(siteId),
        );
    }
    plan(
        siteId: string,
        targets: readonly CollectionUpgradeTarget[],
        artifacts: readonly {
            digest: string;
            release: CollectionRelease;
        }[] = [],
    ): Promise<CollectionUpgradePlan> {
        return prepareCollectionUpgrade(
            this.repository,
            this.collections,
            siteId,
            targets,
            this.analysis,
            async (digest) =>
                artifacts.find((artifact) => artifact.digest === digest) ?? this.collections.getRelease(digest),
        );
    }
    async apply(
        siteId: string,
        targets: readonly CollectionUpgradeTarget[],
        planDigest: string,
    ): Promise<UpgradeIntent> {
        const existing = await this.storage.get<CollectionUpgradePayload>(
            siteId,
            usageDigest({ siteId, planDigest }),
            "collection",
        );
        if (existing) {
            if (usageDigest(existing.payload.targets) !== usageDigest(targets)) {
                throw conflict("Upgrade retry changed its reviewed targets");
            }
            return this.run(existing);
        }
        const plan = await this.plan(siteId, targets);
        if (plan.planDigest !== planDigest) {
            throw conflict("The upgrade plan is stale; repeat the analysis and review the new plan");
        }
        if (plan.status !== "applicable") {
            throw new CollectionUpgradePlanError(plan.status);
        }
        const snapshot = await this.collections.snapshot(siteId);
        const source = snapshot.collections.map(({ release: _, ...installation }) => installation);
        const replacements = new Map(plan.replacements.map((replacement) => [replacement.collectionId, replacement]));
        const intent = await this.storage.begin({
            id: usageDigest({ siteId, planDigest }),
            siteId,
            planDigest,
            kind: "collection",
            payload: { targets: structuredClone(targets), replacements: plan.replacements },
            expectedRevision: plan.expectedRevision,
            sourceStateDigest: usageDigest({ revision: plan.expectedRevision, installations: source }),
            targetStateDigest: usageDigest({
                revision: plan.expectedRevision + 1,
                installations: source.map((installed) => replacements.get(installed.collectionId) ?? installed),
            }),
            status: "prepared",
            createdAt: new Date().toISOString(),
        });
        return this.run(intent);
    }
    async resume(siteId: string, id: string): Promise<UpgradeIntent> {
        const intent = await this.storage.get<CollectionUpgradePayload>(siteId, id, "collection");
        if (!intent) {
            throw Object.assign(new Error("Collection upgrade not found"), { status: 404 });
        }
        return this.run(intent);
    }
    private run(intent: UpgradeIntent): Promise<UpgradeIntent> {
        if (intent.payload.uninstall) {
            return uninstallCollection(
                this.collections,
                this.storage,
                () => this.inventory(intent.siteId),
                intent.siteId,
                intent.payload.uninstall,
                intent.expectedRevision,
                () => this.onCommitted(intent.siteId),
                intent,
            );
        }
        return runSiteUpgrade(this.storage, intent, {
            validatePrepared: async (current) => {
                const fresh = await this.plan(current.siteId, current.payload.targets);
                return fresh.planDigest === current.planDigest && fresh.status === "applicable";
            },
            stateDigest: () => this.stateDigest(intent.siteId),
            commit: async (current, assertLease) => {
                const permit = issueUpgradePermit(
                    current.siteId,
                    current.expectedRevision,
                    current.payload.replacements,
                    assertLease,
                );
                return this.collections.commitUpgrade(
                    current.siteId,
                    current.payload.replacements,
                    current.expectedRevision,
                    permit,
                );
            },
            onCommitted: () => this.onCommitted(intent.siteId),
        });
    }
    private async stateDigest(siteId: string): Promise<string> {
        const snapshot = await this.collections.snapshot(siteId);
        return usageDigest({
            revision: snapshot.revision,
            installations: snapshot.collections.map(({ release: _, ...installation }) => installation),
        });
    }
}
function conflict(message: string): Error {
    return Object.assign(new Error(message), { status: 409 });
}

import type { CollectionStore } from "../../core/CollectionStore";
import type { UsageInventory } from "../usage/interfaces";
import type { SiteUpgradeStorage } from "repository/site-upgrades/interfaces";
import type { UpgradeIntent } from "../storage/interfaces";
import { usageDigest } from "../usage/snapshot";
import { runSiteUpgrade } from "repository/site-upgrades/run";

import { refuseUninstallation, uninstallationAttempt } from "repository/site-upgrades/validation";
import type { UninstallationIssue } from "repository/site-upgrades/interfaces";

export async function uninstallCollection(
    collections: CollectionStore,
    storage: SiteUpgradeStorage,
    inventory: () => Promise<UsageInventory>,
    siteId: string,
    collectionId: string,
    expectedRevision: number,
    onCommitted: () => Promise<void>,
    resume?: UpgradeIntent,
): Promise<UpgradeIntent> {
    const attempt = resume
        ? { id: resume.id, intent: resume }
        : await uninstallationAttempt<UpgradeIntent["payload"]>(
              storage,
              siteId,
              usageDigest({ siteId, collectionId, expectedRevision, action: "uninstall" }),
              "collection",
          );
    const { id } = attempt;
    let intent = attempt.intent;
    if (!intent) {
        const snapshot = await collections.snapshot(siteId);
        if (snapshot.revision !== expectedRevision) {
            throw Object.assign(new Error("Collection revision changed"), { status: 409, code: "revision_conflict" });
        }
        if (!snapshot.collections.some((item) => item.collectionId === collectionId)) {
            throw Object.assign(new Error("Collection is not installed"), { status: 404 });
        }
        const dependents = snapshot.collections.filter(({ release }) =>
            release.dependencies?.some((dependency) => dependency.collectionId === collectionId),
        );
        if (dependents.length) {
            refuseUninstallation(
                dependents.map((item) => ({
                    code: "required-collection",
                    location: `collection:${item.collectionId}/dependencies`,
                    message: `${item.collectionId} requires ${collectionId}`,
                })),
            );
        }
        const usage = await inventory();
        assertUnused(usage, collectionId);
        const installations = snapshot.collections.map(({ release: _, ...item }) => item);
        intent = await storage.begin({
            id,
            siteId,
            kind: "collection",
            expectedRevision,
            planDigest: usage.digest,
            sourceStateDigest: usageDigest({ revision: expectedRevision, installations }),
            targetStateDigest: usageDigest({
                revision: expectedRevision + 1,
                installations: installations.filter((item) => item.collectionId !== collectionId),
            }),
            payload: { uninstall: collectionId, targets: [], replacements: [] },
            status: "prepared",
            createdAt: new Date().toISOString(),
        });
    }
    return runSiteUpgrade(storage, intent, {
        validatePrepared: async (current) => {
            const usage = await inventory();
            return usage.digest === current.planDigest && unusedIssues(usage, collectionId).length === 0;
        },
        stateDigest: async () => {
            const snapshot = await collections.snapshot(siteId);
            return usageDigest({
                revision: snapshot.revision,
                installations: snapshot.collections.map(({ release: _, ...item }) => item),
            });
        },
        commit: async (current, assertLease) => {
            await assertLease();
            return collections.uninstall(siteId, collectionId, current.expectedRevision);
        },
        onCommitted,
    });
}

function unusedIssues(usage: UsageInventory, collectionId: string): UninstallationIssue[] {
    const issues = usage.unknown.map((message) => ({ code: "incomplete", location: "usage", message }));
    if (!usage.complete) {
        issues.push({ code: "incomplete", location: "usage", message: "Usage inventory is incomplete" });
    }
    for (const reference of usage.references) {
        if (
            reference.type === "resource" &&
            reference.collectionId === collectionId &&
            !reference.location.startsWith(`collection:${collectionId}/`)
        ) {
            issues.push({
                code: "resource-used",
                location: reference.location,
                message: `${reference.kind} ${reference.id} is still used`,
            });
        }
    }
    return issues;
}

function assertUnused(usage: UsageInventory, collectionId: string): void {
    const issues = unusedIssues(usage, collectionId);
    if (issues.length) {
        refuseUninstallation(issues);
    }
}

import { siteUsageInventory, CollectionStore } from "@bernouy/repository/collections/installations";
import type { CapabilityUse } from "@bernouy/repository/collections/installations";
import { MongoCollectionStorage } from "@bernouy/repository/collections/mongo";
import { MongoContentRepository } from "@bernouy/content/mongo";
import { validateCapabilityUsage } from "@bernouy/repository/providers/selections";
import { workflowUsage } from "@bernouy/workflows/mongo";
import { parseCapabilityGrants } from "@bernouy/ulvia-sources/execution/selections";
import type { Db } from "mongodb";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type { StoredContractSelections } from "@bernouy/ulvia-sources/execution/selections";
import type { ExecutionPlan } from "../../runtime/instances/system/execution/validation/support";
import type { migrationStores } from "../forms/stores";
import type { previewSelection } from "../forms/preview";

export async function inspectSystemConsumers(
    db: Db,
    stores: ReturnType<typeof migrationStores>,
    selected: StoredContractSelections,
    next: Awaited<ReturnType<typeof previewSelection>>,
    source: ExecutionPlan,
    installationId: string,
    retirements: readonly AdmittedContractRelease[],
) {
    const retiredDenials = selected.grants.denied.filter((denial) =>
        retirements.some(
            ({ release }) =>
                next.plan.selections.some(
                    (pin) => pin.contractId === denial.contractId && pin.installationId === installationId,
                ) &&
                release.contractId === denial.contractId &&
                release.capabilities.some(
                    (capability) => capability.id === denial.capabilityId && capability.deprecation?.retirement,
                ),
        ),
    );
    const grants = parseCapabilityGrants({
        ...selected.grants,
        denied: selected.grants.denied.filter((denial) => !retiredDenials.includes(denial)),
    });
    const inventory = await siteUsageInventory(
        new MongoContentRepository(db),
        new CollectionStore(new MongoCollectionStorage(db), stores.releases),
        "default",
        [],
        [],
    );
    const workflows = await workflowUsage(db, 10000);
    if (!inventory.complete || !workflows.complete) {
        throw new Error("SYSTEM_MIGRATION_USAGE_INCOMPLETE");
    }
    const requirements = inventory.references.filter(
        (reference): reference is CapabilityUse => reference.type === "capability" && reference.scope === "runtime",
    );
    // The recipe already proves surviving HTTP/domain semantics. Consumers must still satisfy target ranges and grants.
    const issues = await validateCapabilityUsage(
        { complete: true, revision: inventory.digest, requirements, unknown: [] },
        next.plan.selections,
        next.plan.selections,
        grants,
        next.plan.dependencies,
        next.releases,
    );
    if (issues.length) {
        throw new Error(`SYSTEM_MIGRATION_CONSUMER:${issues[0]!.location}:${issues[0]!.code}`);
    }
    if (
        workflows.targets.some(
            (target) =>
                target.installationId === installationId &&
                source.contracts.some(
                    (pin) =>
                        pin.contractId === target.contractId &&
                        pin.version === target.version &&
                        !next.plan.selections.some(
                            (selected) => selected.contractId === pin.contractId && selected.digest === pin.digest,
                        ),
                ),
        )
    ) {
        throw new Error("SYSTEM_MIGRATION_WORKFLOW_IN_USE");
    }
    return { grants, retiredDenials, usage: inventory.digest, workflows: workflows.revision };
}

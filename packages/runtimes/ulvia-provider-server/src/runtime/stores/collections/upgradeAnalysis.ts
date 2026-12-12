import { validateCapabilityUsage } from "@bernouy/repository/providers/selections";
import type {
    CollectionUpgradeAnalysis,
    CapabilityUse,
    UpgradeIssue,
} from "@bernouy/repository/collections/installations";
import type { ContractSelectionStore } from "@bernouy/repository/providers/selections";
import type { ContractSelectionDependencySource } from "@bernouy/ulvia-sources/execution/selections";
import { type ReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";

/** Explicit Edge/Provider consumers; catalogue-only demonstrations add no execution grant. */
const INTERNAL = [
    ["ulvia/cms.observability", "logs.append"],
    ["ulvia/cms.observability", "logs.query"],
    ["ulvia/cms.observability", "logs.get"],
    ["ulvia/cms.observability", "logs.aggregate"],
    ["ulvia/cms.installations", "capabilities.describe"],
    ["ulvia/cms.access", "resolve-actor"],
    ["ulvia/cms.installations", "list-provider-installations"],
    ["ulvia/cms.installations", "gateway.route.get"],
    ["ulvia/cms.installations", "gateway.identity.resolve"],
    ["ulvia/cms.installations", "gateway.audit.append"],
    ["ulvia/cms.installations", "gateway.invocation.issue"],
] as const;

export function createCollectionUpgradeAnalysis(
    siteId: string,
    selections: ContractSelectionStore,
    releases: ReleaseCatalogue,
    dependencies: ContractSelectionDependencySource,
): CollectionUpgradeAnalysis {
    return {
        requiredConsumers: ["edge-provider"],
        contributors: [
            {
                id: "edge-provider",
                snapshot: async () => {
                    const selected = await selections.get(siteId);
                    return {
                        revision: JSON.stringify({
                            selected,
                            dependencyRevision: (await dependencies.capture(siteId)).revision,
                        }),
                        complete: selected !== null,
                        references: [
                            ...(selected?.plan.selections.some(
                                ({ contractId }) => contractId === "ulvia/cms.monitoring",
                            )
                                ? [
                                      {
                                          type: "capability",
                                          contractId: "ulvia/cms.monitoring",
                                          capabilityId: "metrics.append",
                                          versionRange: "^1.0.0",
                                          scope: "runtime",
                                          location: "internal:edge-provider/ulvia/cms.monitoring/metrics.append",
                                      } satisfies CapabilityUse,
                                  ]
                                : []),
                            ...INTERNAL.map(
                                ([contractId, capabilityId]): CapabilityUse => ({
                                    type: "capability",
                                    contractId,
                                    capabilityId,
                                    versionRange: contractId === "ulvia/cms.installations" ? "^3.0.0" : "^2.0.0",
                                    scope: "runtime",
                                    location: `internal:edge-provider/${contractId}/${capabilityId}`,
                                }),
                            ),
                            {
                                type: "capability",
                                contractId: "ulvia/cms.content",
                                capabilityId: "delivery.resolve-resource",
                                versionRange: "^2.0.0",
                                scope: "runtime",
                                location: "internal:edge-provider/ulvia/cms.content/delivery",
                            } as const,
                        ],
                    };
                },
            },
        ],
        validateCapabilities: async (references) => {
            const selected = await selections.get(siteId);
            if (!selected) {
                return [{ code: "incomplete", location: "selections", message: "Contract selections are unavailable" }];
            }
            const issues = await validateCapabilityUsage(
                { complete: true, revision: String(selected.revision), requirements: references, unknown: [] },
                selected.plan.selections,
                selected.plan.selections,
                selected.grants,
                selected.plan.dependencies,
                releases,
            );
            return issues.map(
                (issue): UpgradeIssue => ({
                    ...issue,
                    code: issue.code === "incomplete" ? "incomplete" : "invalid-capability",
                }),
            );
        },
    };
}

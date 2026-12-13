import { validateCapabilityUsage } from "@bernouy/repository/providers/selections";
import type {
    CollectionUpgradeAnalysis,
    CapabilityUse,
    UpgradeIssue,
} from "@bernouy/repository/collections/installations";
import type { SourceSelectionStore, SourceInstallationStore } from "@bernouy/repository/sources/runtime";
import type { SourceReleaseReader } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { ContractSelectionDependency, ContractSelection } from "@bernouy/ulvia-sources/execution/selections";
import { type ReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";

/** Explicit Edge/Provider consumers; catalogue-only demonstrations add no execution grant. */
const INTERNAL = [
    ["ulvia/cms.observability", "logs.append"],
    ["ulvia/cms.observability", "logs.query"],
    ["ulvia/cms.observability", "logs.get"],
    ["ulvia/cms.observability", "logs.aggregate"],
    ["ulvia/cms.installations", "capabilities.describe"],
    ["ulvia/cms.access", "resolve-actor"],
    ["ulvia/cms.installations", "sources.installations.list"],
    ["ulvia/cms.installations", "sources.installations.get"],
    ["ulvia/cms.installations", "sources.installations.set-status"],
    ["ulvia/cms.installations", "sources.selections.get"],
    ["ulvia/cms.installations", "sources.selections.replace"],
] as const;

export function createCollectionUpgradeAnalysis(
    readers: { selections: SourceSelectionStore; installations: SourceInstallationStore; sources: SourceReleaseReader },
    releases: ReleaseCatalogue,
): CollectionUpgradeAnalysis {
    const { selections, installations, sources } = readers;
    const { scope } = selections;
    const snapshot = async () => {
        const head = await selections.current(scope);
        const selected = await selections.get(scope);
        if (!head || !selected || head.revision !== selected.revision || selected.selections.length > 128) {
            return null;
        }
        const pins = selected.review.installations;
        const current = await installations.authorityState(pins.map((row) => row.reference));
        if (
            current.length !== pins.length ||
            current.some(
                (row, index) =>
                    row.authorityDigest !== pins[index]!.authorityDigest ||
                    canonicalizeIJson(row.reference) !== canonicalizeIJson(pins[index]!.reference),
            ) ||
            canonicalizeIJson(await selections.current(scope)) !== canonicalizeIJson(head)
        ) {
            return null;
        }
        return { head, selected };
    };
    return {
        requiredConsumers: ["edge-provider"],
        contributors: [
            {
                id: "edge-provider",
                snapshot: async () => {
                    const state = await snapshot();
                    return {
                        revision: canonicalizeIJson(state?.head ?? null),
                        complete: Boolean(state),
                        references: [
                            ...(state?.selected.selections.some((pin) => pin.sourceId === "ulvia/cms.monitoring")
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
            const state = await snapshot();
            const incomplete = [
                { code: "incomplete" as const, location: "selections", message: "Source selections are unavailable" },
            ];
            if (!state) {
                return incomplete;
            }
            const { selected } = state;
            const apis: ContractSelection[] = [];
            const dependencies: ContractSelectionDependency[] = [];
            let bytes = 0;
            for (const pin of selected.selections) {
                const source = await sources.get(pin.sourceId, pin.version);
                if (!source || source.digest !== pin.digest) {
                    return incomplete;
                }
                bytes += Buffer.byteLength(source.canonicalJson);
                if (bytes > 32 * 1024 * 1024 || dependencies.length + source.release.requires.length > 8192) {
                    return incomplete;
                }
                const { api } = await sourceExecutionProjection(source);
                apis.push({
                    siteId: scope.siteId,
                    installationId: pin.installationId,
                    contractId: pin.sourceId,
                    version: pin.version,
                    digest: api.digest,
                });
                for (const { sourceId, ...requirement } of source.release.requires) {
                    dependencies.push({
                        source: "implementation",
                        fromContractId: pin.sourceId,
                        fromInstallationId: pin.installationId,
                        contractId: sourceId,
                        ...requirement,
                        present: selected.selections.some((entry) => entry.sourceId === sourceId),
                    });
                }
            }
            const issues = await validateCapabilityUsage(
                { complete: true, revision: state.head.stateDigest, requirements: references, unknown: [] },
                apis,
                apis,
                {
                    default: selected.grants.default,
                    denied: selected.grants.denied.map(({ sourceId: contractId, capabilityId }) => ({
                        contractId,
                        capabilityId,
                    })),
                },
                dependencies,
                releases,
            );
            if ((await snapshot())?.head.stateDigest !== state.head.stateDigest) {
                return incomplete;
            }
            return issues.map(
                (issue): UpgradeIssue => ({
                    ...issue,
                    code: issue.code === "incomplete" ? "incomplete" : "invalid-capability",
                }),
            );
        },
    };
}

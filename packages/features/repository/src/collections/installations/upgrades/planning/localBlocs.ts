import { serializeSiteBlocMarkup, siteBlocSlotContracts } from "@bernouy/content";
import { assertContentRefsExist, validateBlocDocument } from "@bernouy/content/page-document";
import type { PageDocumentBlocContract } from "@bernouy/content/page-document";
import type { UsageSnapshot } from "../usage/snapshot";
import type { UpgradeIssue } from "../interfaces";

/** Templates and insertion defaults retain their owning Bloc context; neither is a standalone Page. */
export async function validateLocalBlocTemplates(
    snapshot: UsageSnapshot,
    catalogue: readonly (Omit<PageDocumentBlocContract, "slots"> & {
        slots?: PageDocumentBlocContract["slots"];
        markupHTML: string;
    })[],
): Promise<UpgradeIssue[]> {
    const contracts = catalogue.map((bloc) => ({ ...bloc, slots: bloc.slots ?? {} }));
    const issues: UpgradeIssue[] = [];
    let bytes = 0;
    const inspect = (
        contract: PageDocumentBlocContract,
        fixedContent: string,
        defaultContent: string | undefined,
        location: string,
    ) => {
        bytes += 2 * (fixedContent.length + (defaultContent?.length ?? 0));
        if (bytes > 64 * 1024 * 1024) {
            throw new RangeError("Local Bloc template analysis exceeded its bounded byte budget.");
        }
        try {
            validateBlocDocument(
                { ...contract, fixedContent, ...(defaultContent ? { defaultContent } : {}) },
                contracts,
            );
        } catch (error) {
            issues.push({
                code: "incompatible-content",
                location,
                message: error instanceof Error ? error.message : "Incompatible local Bloc template",
            });
        }
    };
    try {
        for (const record of snapshot.records.filter(({ contributionId }) => !contributionId)) {
            const artifact = record.artifact;
            if (artifact) {
                inspect(
                    { ...artifact, slots: artifact.slots ?? {} },
                    artifact.markupHTML,
                    artifact.defaultContent,
                    `local-bloc:${record.tag}/markup`,
                );
                if (artifact.initialDocument) {
                    try {
                        await assertContentRefsExist(
                            { getBlocsList: async () => [...catalogue] },
                            artifact.initialDocument.html,
                            {},
                            { complete: false },
                        );
                    } catch (error) {
                        issues.push({
                            code: "incompatible-content",
                            location: `local-bloc:${record.tag}/example`,
                            message: error instanceof Error ? error.message : "Incompatible insertion example",
                        });
                    }
                }
            }
            for (const [name, snapshot] of [
                ["draft", record.siteDefinition?.draft],
                ["published", record.siteDefinition?.published],
            ] as const) {
                if (!snapshot) {
                    continue;
                }
                const slots = siteBlocSlotContracts(snapshot);
                inspect(
                    { id: record.tag, kind: "composition", root: { accepts: ["div"] }, slots },
                    serializeSiteBlocMarkup(snapshot, { controller: false }),
                    snapshot.defaultContent,
                    `local-bloc:${record.tag}/${name}/structure`,
                );
            }
        }
    } catch (error) {
        issues.push({
            code: "incomplete",
            location: "local-blocs",
            message: error instanceof Error ? error.message : "Local Bloc analysis failed",
        });
    }
    return issues;
}

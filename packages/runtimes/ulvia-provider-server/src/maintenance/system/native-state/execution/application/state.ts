import type {
    SourceInstallation,
    StoredSourceSelections,
    SourceSelectionCatalogue,
} from "@bernouy/ulvia-sources/runtime";
import { validateSourceInstallation, planSourceSelections } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { sha256Digest } from "@bernouy/binary-media";
import type { OfficialSourceStateIntent } from "../intent";

export async function applicationState(intent: OfficialSourceStateIntent, catalogue: SourceSelectionCatalogue) {
    const installations: SourceInstallation[] = [];
    for (const entry of intent.proposal.installations) {
        const { source: pin, ...fields } = entry.candidate;
        const source = await catalogue.get(pin.sourceId, pin.version);
        if (!source || source.digest !== pin.digest) {
            throw new Error("SYSTEM_SOURCE_STATE_CATALOGUE_MISMATCH");
        }
        installations.push(
            validateSourceInstallation(
                {
                    ...fields,
                    format: "ulvia-source-installation/v1",
                    status: entry.status,
                    createdAt: entry.createdAt,
                    updatedAt: intent.approvedAt,
                    approval: { source: pin, approvedAt: intent.approvedAt, approvedBy: intent.approvedBy },
                },
                source,
            ),
        );
    }
    const plan = await planSourceSelections(
        { instanceId: intent.instanceId, siteId: intent.siteId },
        intent.proposal.selections,
        {
            installations,
            sources: catalogue,
            grants: intent.proposal.grants,
        },
    );
    if (canonicalizeIJson(plan.authority) !== canonicalizeIJson(intent.proposal.authority)) {
        throw new Error("SYSTEM_SOURCE_STATE_AUTHORITY_CHANGED");
    }
    const pins = await Promise.all(
        plan.selections.map(async (selection) => {
            const installation = installations.find(
                (entry) =>
                    entry.id === selection.installationId && entry.approval.source.sourceId === selection.sourceId,
            )!;
            return {
                reference: {
                    instanceId: intent.instanceId,
                    siteId: intent.siteId,
                    sourceId: selection.sourceId,
                    installationId: selection.installationId,
                },
                authorityDigest: await sha256Digest(new TextEncoder().encode(canonicalizeIJson(installation))),
            };
        }),
    );
    const state: StoredSourceSelections = {
        format: "ulvia-source-selections/v1",
        instanceId: intent.instanceId,
        siteId: intent.siteId,
        revision: 1,
        selections: plan.selections,
        grants: intent.proposal.grants,
        review: {
            planDigest: await sha256Digest(new TextEncoder().encode(canonicalizeIJson(plan))),
            installations: pins,
        },
        updatedAt: intent.approvedAt,
    };
    return deepFreeze({ installations, state });
}

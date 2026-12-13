import type { ProviderInstanceRecord, SystemInstallationPlan } from "@bernouy/ulvia-provider";
import type { SourceCatalogue } from "@bernouy/repository/sources";
import type { SourceInstallationStore, SourceSelectionStore } from "@bernouy/repository/sources/runtime";
import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { resolveContract } from "@bernouy/ulvia-sources/language";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { assertInstalledSources } from "../validation/sources";
import type { ProviderExecutionSupport } from "../validation/support";
import { officialSourceIdentity } from "./identity";

type Readers = {
    assertTransitionComplete(): Promise<void>;
    sources: SourceCatalogue;
    selections: Pick<SourceSelectionStore, "get" | "current">;
    installations: Pick<SourceInstallationStore, "page">;
};

export async function assertSystemSources(
    plan: SystemInstallationPlan,
    sources: SourceCatalogue,
    support: ProviderExecutionSupport,
) {
    if (
        !support.sources.length ||
        plan.manifest.providerId !== support.providerId ||
        !plan.sources?.length ||
        plan.sources.length > 128 ||
        plan.sources.some(({ sourceId }) =>
            ["ulvia/cluster.logs", "ulvia/agents.operator", "ulvia/provider.routing", "ulvia/provider.tls"].includes(
                sourceId,
            ),
        )
    ) {
        throw new Error("Invalid CMS system Source inventory");
    }
    await assertInstalledSources(plan, sources, support);
    for (const pin of plan.contracts) {
        support.assert(pin, "system API");
    }
}

/** Reopen approvals without trusting a previous observation or consulting aggregate catalogues. */
export async function installedSourcePlan(
    instance: ProviderInstanceRecord,
    stores: Readers,
    support: ProviderExecutionSupport,
    endpoint: string,
) {
    const scope = { instanceId: instance.id, siteId: "default" };
    const plan = instance.systemPlan;
    await stores.assertTransitionComplete();
    const head = await stores.selections.current(scope);
    const selected = await stores.selections.get(scope);
    if (!plan || !head || !selected || head.revision !== selected.revision) {
        throw new Error("Native Source state is missing; explicit migration required");
    }
    await assertSystemSources(plan, stores.sources, support);
    const pins = new Map(
        plan.sources!.filter((pin) => pin.sourceId !== "ulvia/provider.connections").map((pin) => [pin.sourceId, pin]),
    );
    const protectedIds = new Set(["ulvia/cms.access", "ulvia/cms.installations"]);
    for (const id of ["ulvia/cms.hosting", "ulvia/cms.monitoring", "ulvia/cms.observability"]) {
        if (pins.has(id)) {
            protectedIds.add(id);
        }
    }
    const seen = new Set<string>();
    let after: string | undefined;
    let count = 0;
    do {
        const page = await stores.installations.page({ limit: 100, ...(after ? { after } : {}) });
        for (const { installation, authorityDigest } of page.items) {
            if (++count > 256) {
                throw new Error("Source installation inventory exceeds its bound");
            }
            if (installation.endpoint !== endpoint || installation.accountId !== instance.id) {
                continue;
            }
            const pin = installation.approval.source;
            const id = pin.sourceId;
            const identity = officialSourceIdentity({ ...scope, sourceId: id, installationId: installation.id });
            if (
                seen.has(id) ||
                !pins.has(id) ||
                installation.authorityId !== support.providerId ||
                canonicalizeIJson(pins.get(id)) !== canonicalizeIJson(pin) ||
                installation.runtimeInstanceId !== identity.runtimeInstanceId ||
                !installation.gatewayCredentialRef
            ) {
                throw new Error("Unsupported or ambiguous local Source installation");
            }
            seen.add(id);
            if (
                protectedIds.has(id) &&
                installation.status === "enabled" &&
                selected.review.installations.some(
                    (row) =>
                        row.reference.sourceId === id &&
                        row.reference.installationId === installation.id &&
                        row.authorityDigest === authorityDigest,
                ) &&
                selected.selections.some(
                    (entry) =>
                        entry.sourceId === id &&
                        entry.installationId === installation.id &&
                        entry.version === pin.version &&
                        entry.digest === pin.digest,
                )
            ) {
                protectedIds.delete(id);
            }
        }
        after = page.nextCursor;
    } while (after);
    if (
        protectedIds.size ||
        seen.size !== pins.size ||
        canonicalizeIJson(await stores.selections.current(scope)) !== canonicalizeIJson(head)
    ) {
        throw new Error("Incomplete or changed native Source state");
    }
    return deepFreeze({
        ...plan,
        sources: [...pins.values()],
        contracts: plan.contracts.filter((pin) => pins.has(pin.contractId)),
    });
}

/** Immutable API witnesses for SDK and collection v1 consumers. No independent persisted release. */
export async function systemSourceApis(plan: SystemInstallationPlan, sources: SourceCatalogue) {
    const catalogue = new SourceApiCatalogue(sources);
    const result = [];
    for (const pin of plan.contracts) {
        const record = await catalogue.get(pin.contractId, pin.version);
        if (!record || record.admission.digest !== pin.digest) {
            throw new Error("Missing exact Source API");
        }
        result.push(await resolveContract(catalogue, record.admission));
    }
    return Object.freeze(result);
}

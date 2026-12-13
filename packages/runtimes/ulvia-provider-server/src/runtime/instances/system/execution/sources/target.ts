import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { retainedCandidate, upgradeLocalSource } from "./upgrade";
import type { OfficialInstanceProvisioningTarget, InstanceTransitionRecord } from "@bernouy/ulvia-provider";
import type { ProviderRepositorySource } from "@bernouy/repository/providers/sources";
import type { InstanceComposition } from "../../../composition/ProviderInstanceHost";
import type { ProviderExecutionSupport } from "../validation/support";
import { initializeOfficialAdministrator } from "../../../instanceInitialization";
import { initializeAccountTemplates } from "../../../../authentication/templates/initialize";
import { templateServiceIdentity } from "../../../../authentication/templates/identity";
import { assertSystemSources } from "./installed";
import { localCandidates, provisionLocalSource, type ProvisioningKeys } from "./provision";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** The durable transition v1 step names are retained across crash recovery. Each step writes only native state. */
export function sourceProvisioningTarget(options: {
    transition: InstanceTransitionRecord;
    composition: InstanceComposition;
    credentials: ProvisioningKeys;
    endpoint: string;
    inventory: ProviderRepositorySource;
    support: ProviderExecutionSupport;
}): OfficialInstanceProvisioningTarget {
    const { composition, credentials, endpoint, support, inventory, transition } = options;
    const { stores, sourceGateway } = composition;
    const { scope, selections, sources } = sourceGateway;
    if (transition.kind === "upgrade" && !transition.sourcePlan?.sources?.length) {
        throw new Error("Missing approved Source upgrade baseline");
    }
    const prior = (id: string) => {
        const entry =
            transition.kind === "upgrade"
                ? transition.sourcePlan?.sources?.find((pin) => pin.sourceId === id)
                : undefined;
        return entry ? parseSourceReference(entry) : undefined;
    };
    const additions = (plan: InstanceTransitionRecord["targetPlan"]) =>
        localCandidates(scope, plan, endpoint).filter(({ source }) =>
            transition.kind === "registry"
                ? source.sourceId === "ulvia/repository"
                : !transition.sourcePlan?.sources?.some(
                      (pin) => pin.sourceId === source.sourceId && pin.digest === source.digest,
                  ),
        );
    return {
        async registryInstalled() {
            const [registry] = additions(transition.targetPlan);
            if (!registry || registry.source.sourceId !== "ulvia/repository") {
                throw new Error("Missing Registry Source candidate");
            }
            return !!(await sourceGateway.installations.get({
                ...scope,
                sourceId: registry.source.sourceId,
                installationId: registry.id,
            }));
        },
        async importManifest(plan, execution) {
            execution.throwIfLeaseLost();
            if (!inventory.readSourceReleases) {
                throw new Error("Source inventory unavailable");
            }
            for (const source of await inventory.readSourceReleases()) {
                execution.throwIfLeaseLost();
                await sources.publish(source);
            }
            await assertSystemSources(plan, sources, support);
        },
        async connectProvider(plan, execution) {
            await assertSystemSources(plan, sources, support);
            for (const candidate of additions(plan)) {
                const before = prior(candidate.source.sourceId);
                if (before) {
                    await upgradeLocalSource(composition, credentials, candidate, before, execution);
                } else {
                    await provisionLocalSource(composition, credentials, candidate, execution);
                }
            }
        },
        async selectContracts(plan, execution) {
            execution.throwIfLeaseLost();
            const previous = await selections.get(scope);
            const fresh = transition.kind === "provision";
            if (!fresh && !previous) {
                throw new Error("Cannot extend missing Source selections");
            }
            const candidates = additions(plan);
            const selected = [...(previous?.selections ?? [])];
            for (const candidate of candidates) {
                const { source } = candidate;
                const before = prior(source.sourceId);
                const index = selected.findIndex((row) => row.sourceId === source.sourceId);
                let id = candidate.id;
                if (before) {
                    const retained = await retainedCandidate(composition, candidate, before);
                    if (retained.stored.installation.approval.source.digest !== source.digest) {
                        throw new Error("Source upgrade approval incomplete");
                    }
                    id = retained.candidate.id;
                    if (index < 0 || selected[index]!.installationId !== id) {
                        continue;
                    }
                } else if (source.sourceId === "ulvia/cms.forms" || index >= 0) {
                    if (
                        !fresh &&
                        transition.kind === "registry" &&
                        index >= 0 &&
                        selected[index]!.installationId !== id
                    ) {
                        throw new Error("Conflicting Registry selection");
                    }
                    continue;
                }
                const entry = { ...scope, ...source, installationId: id };
                if (index < 0) {
                    selected.push(entry);
                } else {
                    selected[index] = entry;
                }
            }
            const grants = previous?.grants ?? { default: "allow-selected" as const, denied: [] };
            const next = candidates
                .filter(({ source }) => source.sourceId !== "ulvia/cms.forms")
                .map(({ source, id }) => ({ ...scope, ...source, installationId: id }));
            if (
                fresh &&
                previous &&
                (previous.revision !== 1 ||
                    previous.selections.length !== next.length ||
                    previous.grants.denied.length ||
                    next.some(
                        (pin) =>
                            !previous.selections.some((entry) => canonicalizeIJson(entry) === canonicalizeIJson(pin)),
                    ))
            ) {
                throw new Error("Unexpected initial Source selections");
            }
            if (!previous || canonicalizeIJson(previous.selections) !== canonicalizeIJson(selected)) {
                await selections.replace(scope, selected, previous?.revision ?? 0, grants, async () =>
                    execution.throwIfLeaseLost(),
                );
            }
            const templates = candidates.find(({ source }) => source.sourceId === "ulvia/cms.email-templates");
            if (templates && !prior(templates.source.sourceId)) {
                const identity = templateServiceIdentity({
                    installationId: templates.id,
                    endpoint,
                    accountId: scope.instanceId,
                    instanceId: templates.runtimeInstanceId,
                });
                await initializeAccountTemplates(
                    stores.accountEmailConfiguration,
                    stores.emailTemplates,
                    identity,
                    () => execution.throwIfLeaseLost(),
                );
            }
            execution.throwIfLeaseLost();
        },
        async initializeSetup(_plan, execution) {
            execution.throwIfLeaseLost();
            await stores.initializationState.initialize(scope.siteId);
            execution.throwIfLeaseLost();
        },
        initializeAdministrator: (administrator, execution) =>
            initializeOfficialAdministrator(composition, administrator, execution),
    };
}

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
    const additions = (plan: InstanceTransitionRecord["targetPlan"]) =>
        localCandidates(scope, plan, endpoint).filter(({ source }) =>
            transition.kind === "registry"
                ? source.sourceId === "ulvia/repository"
                : !transition.sourcePlan?.sources?.some(
                      (pin) => pin.sourceId === source.sourceId && pin.digest === source.digest,
                  ),
        );
    return {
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
                await provisionLocalSource(composition, credentials, candidate, execution);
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
            const next = candidates
                .filter(
                    ({ source }) =>
                        source.sourceId !== "ulvia/cms.forms" ||
                        previous?.selections.some((pin) => pin.sourceId === source.sourceId),
                )
                .map(({ source, id }) => ({ ...scope, ...source, installationId: id }));
            const ids = new Set(next.map((pin) => pin.sourceId));
            const selected = [...(previous?.selections ?? []).filter((pin) => !ids.has(pin.sourceId)), ...next];
            const grants = previous?.grants ?? { default: "allow-selected" as const, denied: [] };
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
            if (templates) {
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

import { createSourceAdministration, SourceAdministrationError } from "@bernouy/repository/sources/runtime";
import { withSiteWriteFence } from "@bernouy/repository/upgrades";
import type { InstallationServices } from "@bernouy/repository/features/installations";
import type { createNativeSourceGateway } from "..";
import type { ProviderStores } from "../../../../stores/providerStores";

/** Host-verified native context plus a private same-Core acceptance witness, independently of Source forward credentials. */
export function nativeSourceAdministration(
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    storage: ProviderStores["upgradeStorage"],
    authorityId: string,
    systemSources: readonly string[],
): NonNullable<InstallationServices["sourceAdministration"]> {
    const scope = gateway.scope;
    return createSourceAdministration({
        scope,
        installations: withSiteWriteFence(gateway.installations, storage, scope.siteId, ["setStatus"], ["setStatus"]),
        selections: withSiteWriteFence(gateway.selections, storage, scope.siteId, ["replace"], ["replace"]),
        protectedSources: [
            { sourceId: "ulvia/cms.access", capabilityIds: ["resolve-actor", "inspect-actor"] },
            {
                sourceId: "ulvia/cms.installations",
                capabilityIds: [
                    "sources.installations.list",
                    "sources.installations.get",
                    "sources.installations.set-status",
                    "sources.selections.get",
                    "sources.selections.replace",
                ],
            },
            ...systemSources
                .filter((sourceId) =>
                    ["ulvia/cms.hosting", "ulvia/cms.monitoring", "ulvia/cms.observability"].includes(sourceId),
                )
                .map((sourceId) => ({ sourceId, capabilityIds: [] })),
        ],
        administrator: async (context, input) => {
            const claims = context.sourceInvocation;
            if (
                !claims ||
                claims.instanceId !== scope.instanceId ||
                claims.siteId !== scope.siteId ||
                context.providerId !== authorityId ||
                context.siteId !== scope.siteId ||
                context.controlAuthority ||
                claims.source.sourceId !== "ulvia/cms.installations" ||
                claims.requested.sourceId !== "ulvia/cms.installations" ||
                claims.actor.kind !== "administrator" ||
                claims.origin ||
                claims.rootRequestId
            ) {
                throw new SourceAdministrationError("FORBIDDEN");
            }
            try {
                gateway.acceptedInvocations.assert(claims, input);
                const subjectId = await gateway.identities.resolve({ authorityId }, claims.actor.subjectId);
                if (
                    !subjectId ||
                    (await gateway.inspectActor({ kind: "administrator", subjectId }))?.kind !== "administrator"
                ) {
                    throw new Error("Administrator is unavailable");
                }
            } catch {
                throw new SourceAdministrationError("FORBIDDEN");
            }
        },
    });
}

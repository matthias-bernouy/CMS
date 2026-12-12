import { CatalogueSourceRouteResolver } from "@bernouy/cms-gateway/source";
import { InMemorySourceCatalogue } from "@bernouy/repository/sources";
import {
    InMemorySourceInstallationStore,
    InMemorySourceSelectionStore,
    CatalogueSourceSelectionDependencies,
} from "@bernouy/repository/sources/runtime";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";

export async function nativeDelegationState(
    entries: readonly { source: AdmittedSourceRelease; origin: string; name: string }[],
) {
    const now = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
    const nowMs = Date.parse(now);
    const scope = { instanceId: "cms:delegation", siteId: "site:delegation" };
    const sources = new InMemorySourceCatalogue();
    for (const { source } of entries) {
        await sources.publish(source);
    }
    const catalogue = {
        get: sources.get.bind(sources),
        isSelectable: async (id: string, version: string) => !!(await sources.get(id, version)),
    };
    const installations = new InMemorySourceInstallationStore(scope, catalogue, () => now);
    const selections = new InMemorySourceSelectionStore(
        scope,
        new CatalogueSourceSelectionDependencies(catalogue, installations),
        () => now,
    );
    const approved = await Promise.all(
        entries.map(async ({ source, origin, name }) => {
            const pin = { sourceId: source.release.sourceId, version: source.release.version, digest: source.digest };
            return installations.approve({
                candidate: {
                    ...scope,
                    id: "shared-opaque-installation",
                    source: pin,
                    authorityId: `example/${name}-authority`,
                    accountId: `account:${name}`,
                    runtimeInstanceId: `runtime:${name}`,
                    endpoint: origin,
                    configuration: {},
                    credentialRef: "${" + name.toUpperCase() + "_FORWARD}",
                    gatewayCredentialRef: "${" + name.toUpperCase() + "_REVERSE}",
                },
                report: {
                    protocol: "ulvia-source-runtime/v1",
                    source: pin,
                    instanceId: `runtime:${name}`,
                    account: { id: `account:${name}`, label: name },
                    build: { version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
                    status: "ready",
                },
                preparedAt: now,
                approvedBy: "administrator",
            });
        }),
    );
    await selections.replace(
        scope,
        approved.map(({ installation }) => ({
            ...scope,
            ...installation.approval.source,
            installationId: installation.id,
        })),
        0,
        { default: "allow-selected", denied: [] },
    );
    const resolver = new CatalogueSourceRouteResolver({ scope, sources, installations, selections, now: () => now });
    return { scope, sources, installations, selections, resolver, approved, now, nowMs };
}

import { CatalogueSourceRouteResolver } from "@bernouy/cms-gateway/source";
import { InMemorySourceCatalogue } from "@bernouy/repository/sources";
import {
    InMemorySourceInstallationStore,
    InMemorySourceSelectionStore,
    CatalogueSourceSelectionDependencies,
} from "@bernouy/repository/sources/runtime";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";

export async function nativeExecutionState(source: AdmittedSourceRelease, origin: string) {
    const now = "2026-12-12T00:00:01Z";
    const nowSeconds = () => Date.parse(now) / 1000;
    const sources = new InMemorySourceCatalogue();
    await sources.publish(source);
    const catalogue = {
        get: sources.get.bind(sources),
        isSelectable: async (id: string, version: string) => Boolean(await sources.get(id, version)),
    };
    const scope = { instanceId: "cms:native", siteId: "site:native" };
    const pin = {
        sourceId: source.release.sourceId,
        version: source.release.version,
        digest: source.digest,
    };
    const installations = new InMemorySourceInstallationStore(scope, catalogue, () => now);
    const row = await installations.approve({
        candidate: {
            ...scope,
            id: "retained-installation",
            authorityId: "example/retained-authority",
            source: pin,
            accountId: "remote-account",
            runtimeInstanceId: "runtime:separate-audience",
            endpoint: origin,
            configuration: {},
            credentialRef: "${SOURCE_NATIVE_TOKEN}",
        },
        report: {
            protocol: "ulvia-source-runtime/v1",
            source: pin,
            instanceId: "runtime:separate-audience",
            account: { id: "remote-account", label: "Owned test account" },
            build: { version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
            status: "ready",
        },
        preparedAt: now,
        approvedBy: "administrator",
    });
    const selections = new InMemorySourceSelectionStore(
        scope,
        new CatalogueSourceSelectionDependencies(catalogue, installations),
        () => now,
    );
    await selections.replace(scope, [{ ...scope, ...pin, installationId: row.installation.id }], 0, {
        default: "allow-selected",
        denied: [],
    });
    const resolver = new CatalogueSourceRouteResolver({
        scope,
        sources,
        installations,
        selections,
        now: () => now,
    });
    const route = (await resolver.resolve(scope, pin.sourceId))!;
    return { sources, catalogue, scope, pin, installations, row, selections, resolver, route, now, nowSeconds };
}

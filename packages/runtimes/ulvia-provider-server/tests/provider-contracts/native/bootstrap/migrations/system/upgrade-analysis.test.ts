import { expect, test } from "bun:test";
import {
    InMemorySourceInstallationStore,
    InMemorySourceSelectionStore,
    CatalogueSourceSelectionDependencies,
} from "@bernouy/repository/sources/runtime";
import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { InMemorySourceCatalogue, planSourcePublications } from "@bernouy/repository/sources";
import { createCollectionUpgradeAnalysis } from "../../../../../../src/runtime/stores/collections/upgradeAnalysis";
import { localCandidates } from "../../../../../../src/runtime/instances/system/execution/sources/provision";
import { SystemBootstrap } from "../../../../../../src/runtime/instances/system/execution/SystemBootstrap";
import { bundledBootstrapSources } from "../../../../../../src/runtime/instances/system/bootstrap";

test("collection upgrades validate native dependencies, grants and selected approval fingerprints", async () => {
    const inventory = bundledBootstrapSources();
    const sources = new InMemorySourceCatalogue();
    for (const source of await planSourcePublications(sources, await inventory.providers.readSourceReleases!())) {
        await sources.publish(source);
    }
    const catalogue = { get: sources.get.bind(sources), isSelectable: async () => true };
    const scope = { instanceId: "instance:test", siteId: "default" };
    const now = () => "2026-12-13T10:00:00Z";
    const installations = new InMemorySourceInstallationStore(scope, catalogue, now);
    const selections = new InMemorySourceSelectionStore(
        scope,
        new CatalogueSourceSelectionDependencies(catalogue, installations),
        now,
    );
    const pins = [];
    const plan = await new SystemBootstrap(inventory).control();
    for (const candidate of localCandidates(scope, plan, "http://ulvia-provider:5103")) {
        const report = {
            protocol: "ulvia-source-runtime/v1",
            source: candidate.source,
            instanceId: candidate.runtimeInstanceId,
            account: { id: scope.instanceId, label: "Control" },
            build: { version: "1.0.0", digest: "sha256:" + "a".repeat(64) },
            status: "ready",
        };
        await installations.approve({ candidate, report, preparedAt: now(), approvedBy: "test:operator" });
        pins.push({ ...scope, ...candidate.source, installationId: candidate.id });
    }
    await selections.replace(scope, pins, 0, { default: "allow-selected", denied: [] });
    const analysis = createCollectionUpgradeAnalysis(
        { sources, installations, selections },
        new SourceApiCatalogue(sources),
    );
    const usage = await analysis.contributors[0]!.snapshot(scope.siteId);
    expect(usage.complete).toBeTrue();
    const refs = usage.references.filter((ref) => ref.type === "capability");
    expect(await analysis.validateCapabilities(refs)).toEqual([]);
    await selections.replace(scope, pins, 1, {
        default: "allow-selected",
        denied: [{ sourceId: "ulvia/cms.installations", capabilityId: "sources.installations.list" }],
    });
    expect(await analysis.validateCapabilities(refs)).toContainEqual(
        expect.objectContaining({ code: "invalid-capability", message: expect.stringContaining("cannot be denied") }),
    );
    const target = pins.find((pin) => pin.sourceId === "ulvia/cms.forms")!;
    await installations.setStatus(
        { ...scope, sourceId: target.sourceId, installationId: target.installationId },
        1,
        "disabled",
    );
    expect((await analysis.contributors[0]!.snapshot(scope.siteId)).complete).toBeFalse();
    expect(await analysis.validateCapabilities(refs)).toContainEqual(expect.objectContaining({ code: "incomplete" }));
}, 30_000);

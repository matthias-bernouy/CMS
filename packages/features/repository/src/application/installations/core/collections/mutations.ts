import { CollectionInstallationError } from "repository/collections/installations/core/resourceIsolation/errors";
import { assertResourceCounts } from "./resourceBounds";
import type {
    InstallationServices,
    CollectionSourceReader,
} from "repository/application/installations/interfaces/services";
import type {
    InstallCollectionInput,
    PlanCollectionUpgradeInput,
} from "repository/application/installations/interfaces/inputs";
import { InstallationError } from "repository/application/installations/core/errors";
import {
    configurationObject,
    textOverrides,
} from "repository/application/installations/core/collections/configuration";
import { projectSnapshot, projectUpgradePlan } from "repository/application/installations/core/collections/projection";
export async function collectionTargets(
    value: PlanCollectionUpgradeInput["targets"],
    sources?: CollectionSourceReader,
    prepared?: readonly { digest: string; repositoryId: string }[],
) {
    const staged =
        prepared ??
        (sources
            ? await sources.stage(value)
            : value.map(({ digest, repositoryId }) => ({ digest, ...(repositoryId ? { repositoryId } : {}) })));
    return staged.map((target, index) => {
        const input = value[index]!;
        return {
            ...target,
            ...(input.configurationJson === undefined
                ? {}
                : { configuration: configurationObject(input.configurationJson) }),
            ...(input.textOverridesJson === undefined ? {} : { textOverrides: textOverrides(input.textOverridesJson) }),
        };
    });
}
export async function installCollections(
    services: InstallationServices,
    siteId: string,
    input: InstallCollectionInput,
    maximumResourceCount = 4096,
) {
    const before = await services.collections.listInstalled(siteId);
    if (before.revision !== input.expectedRevision) {
        throw new CollectionInstallationError({
            reason: "REVISION_CHANGED",
            expectedRevision: input.expectedRevision,
            actualRevision: before.revision,
        });
    }
    assertResourceCounts(before.items, maximumResourceCount);
    const staged = await collectionTargets(input.targets, services.sources);
    const installed = new Set(before.items.map(({ collectionId }) => collectionId));
    for (const target of staged) {
        const artifact = await services.collections.getRelease(target.digest);
        const tokens =
            artifact?.release.theme?.categories.reduce(
                (total, category) => total + category.entries.filter((entry) => entry.type !== "font-face").length,
                0,
            ) ?? 0;
        if ((artifact?.release.texts?.length ?? 0) > maximumResourceCount || tokens > maximumResourceCount) {
            throw new InstallationError("INVALID_INPUT");
        }
        if (artifact && installed.has(artifact.release.collectionId)) {
            throw new CollectionInstallationError({
                reason: "ALREADY_INSTALLED",
                collectionId: artifact.release.collectionId,
            });
        }
    }
    return projectSnapshot(await services.collections.installMany(siteId, staged, input.expectedRevision));
}
export async function planCollections(
    services: InstallationServices,
    siteId: string,
    targets: PlanCollectionUpgradeInput["targets"],
    signal?: AbortSignal,
) {
    const prepared = await services.sources?.prepare(targets, signal);
    const staged = await collectionTargets(
        targets,
        services.sources,
        prepared?.map(({ target }) => target),
    );
    return projectUpgradePlan(
        await services.collectionUpgrades.plan(
            siteId,
            staged,
            prepared?.map(({ artifact }) => artifact),
        ),
        structuredClone(targets),
    );
}

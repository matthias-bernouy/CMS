import { rm } from "node:fs/promises";
import { join } from "node:path";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import type { CollectionLifecycle } from "./state";
import type { CollectionLifecycleStorage } from "./storage";
import { boundedCollectionMetadata } from "./evidence/metadata";
import { retainPurgeHistory } from "./evidence/history";
import { syncDirectory } from "../../core/durable";

/** The durable purging state is the visibility boundary; file cleanup is replayable. */
export async function purgeArchivedCollection(
    storage: CollectionLifecycleStorage,
    state: CollectionLifecycle,
    now: number,
) {
    const whole =
        state.collection && state.collection.status !== "deleted" && Date.parse(state.collection.purgeAfter) <= now;
    let targets = whole
        ? state.collection!.versions.filter((version) => state.versions[version]?.status !== "deleted")
        : Object.keys(state.versions).filter((version) => {
              const value = state.versions[version]!;
              return value.status !== "deleted" && Date.parse(value.purgeAfter) <= now;
          });
    targets = [
        ...new Set([
            ...targets,
            ...Object.keys(state.versions).filter((version) => state.versions[version]?.status === "purging"),
        ]),
    ];
    if (!whole && !targets.length) {
        return;
    }
    const resuming =
        state.collection?.status === "purging" ||
        targets.some((version) => state.versions[version]?.status === "purging");
    let metadata: Awaited<ReturnType<typeof boundedCollectionMetadata>> = [];
    if (!resuming) {
        let blockers: string[];
        try {
            metadata = await boundedCollectionMetadata(storage.root);
            blockers = dependencies(state.collectionId, targets, metadata);
        } catch {
            blockers = ["Authoritative dependency inventory is unavailable or exceeds its bounds"];
        }
        if (blockers.length) {
            const records = whole ? [state.collection!] : targets.map((version) => state.versions[version]!);
            if (records.some((record) => JSON.stringify(record.blockers) !== JSON.stringify(blockers))) {
                for (const record of records) {
                    record.blockers = blockers;
                }
                state.revision++;
                await storage.write(state);
            }
            return;
        }
        const artifacts = new Map(
            metadata
                .filter(({ release }) => release.collectionId === state.collectionId)
                .map((artifact) => [artifact.release.version, artifact]),
        );
        for (const version of targets) {
            const artifact = artifacts.get(version);
            if (!artifact) {
                throw new Error("Purge target metadata disappeared");
            }
            const archive = whole ? state.collection! : state.versions[version]!;
            state.versions[version] = {
                reason: archive.reason,
                archivedAt: archive.archivedAt,
                purgeAfter: archive.purgeAfter,
                status: "purging",
                digest: artifact.digest,
                blockers: [],
            };
        }
        if (whole) {
            state.collection!.status = "purging";
            state.collection!.blockers = [];
        }
        state.revision++;
        await storage.write(state);
    }
    // Targets of a whole-collection purge were captured before its visibility switch.
    targets = Object.keys(state.versions)
        .filter((version) => state.versions[version]?.status === "purging")
        .slice(0, 25);
    for (const version of targets) {
        await retainPurgeHistory(
            storage.root,
            { ...state, version },
            state.versions[version]!.digest,
            metadata.find(({ release }) => release.collectionId === state.collectionId && release.version === version),
        );
        const paths = [
            join(storage.root, "releases", state.publisherId, resourceName(state.collectionId), `${version}.json`),
            join(
                storage.root,
                "source-snapshots",
                state.publisherId,
                resourceName(state.collectionId),
                `${version}.json`,
            ),
            join(
                storage.root,
                "recipe-projections",
                state.publisherId,
                resourceName(state.collectionId),
                `${version}.json`,
            ),
        ];
        for (const path of paths) {
            await rm(path, { force: true });
            await syncDirectory(join(path, "..")).catch((error: NodeJS.ErrnoException) => {
                if (error.code !== "ENOENT") {
                    throw error;
                }
            });
        }
        // Asset directories are keyed by the full release digest, never by asset digest.
        await rm(join(storage.root, "assets", "collections", state.versions[version]!.digest.slice(7)), {
            recursive: true,
            force: true,
        });
        await syncDirectory(join(storage.root, "assets", "collections")).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") {
                throw error;
            }
        });
    }
    for (const version of targets) {
        state.versions[version]!.status = "deleted";
    }
    if (
        state.collection?.status === "purging" &&
        !Object.values(state.versions).some(({ status }) => status === "purging")
    ) {
        state.collection.status = "deleted";
    }
    state.revision++;
    await storage.write(state);
}

function dependencies(
    collectionId: string,
    targets: readonly string[],
    metadata: Awaited<ReturnType<typeof boundedCollectionMetadata>>,
) {
    const blockers: string[] = [];
    for (const { release } of metadata) {
        if (release.collectionId === collectionId && targets.includes(release.version)) {
            continue;
        }
        const dependent = release.dependencies?.some(
            (dependency) =>
                dependency.collectionId === collectionId &&
                targets.some((version) => satisfiesVersionRange(version, dependency.versionRange)),
        );
        const included = release.bootstraps?.some((recipe) =>
            recipe.includes?.some(
                (include) => include.collectionId === collectionId && targets.includes(include.version),
            ),
        );
        if (dependent || included) {
            blockers.push(`${release.collectionId}@${release.version} references this collection target`);
            if (blockers.length === 100) {
                break;
            }
        }
    }
    return blockers;
}

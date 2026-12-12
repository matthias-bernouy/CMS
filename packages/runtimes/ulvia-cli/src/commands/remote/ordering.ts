import { compareSemVer, satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import type { CollectionRelease } from "@bernouy/repository/collections";

export function orderCollections<
    T extends { release: Pick<CollectionRelease, "publisherId" | "collectionId" | "version" | "dependencies"> },
>(records: readonly T[]): readonly T[] {
    const pending = [...records].sort((left, right) => compareSemVer(left.release.version, right.release.version));
    const ordered: T[] = [];
    const matches = (
        release: Pick<CollectionRelease, "publisherId" | "collectionId" | "version">,
        dependency: NonNullable<CollectionRelease["dependencies"]>[number],
    ) =>
        release.publisherId === dependency.publisherId &&
        release.collectionId === dependency.collectionId &&
        satisfiesVersionRange(release.version, dependency.versionRange);
    while (pending.length) {
        const index = pending.findIndex(
            ({ release }) =>
                !pending.some(
                    ({ release: other }) =>
                        other.publisherId === release.publisherId &&
                        other.collectionId === release.collectionId &&
                        compareSemVer(other.version, release.version) < 0,
                ) &&
                (release.dependencies ?? []).every(
                    (dependency) =>
                        !records.some((record) => matches(record.release, dependency)) ||
                        ordered.some((record) => matches(record.release, dependency)),
                ),
        );
        if (index === -1) {
            throw new Error("Cannot order local collection dependencies for push all");
        }
        ordered.push(pending.splice(index, 1)[0]!);
    }
    return ordered;
}

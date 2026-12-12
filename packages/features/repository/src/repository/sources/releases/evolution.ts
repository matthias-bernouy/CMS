import { DEFAULT_RELEASE_LIMITS } from "@bernouy/ulvia-sources/language";
import { verifyEvolution } from "@bernouy/ulvia-sources/language/validation";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { SourceReleaseReader } from "@bernouy/ulvia-sources";
import { compareSemVer } from "@bernouy/ulvia-sources/language/compatibility";
import { compareSourceReleases } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";

export async function assertSourceEvolution(
    previous: readonly AdmittedSourceRelease[],
    candidate: AdmittedSourceRelease,
    reader: SourceReleaseReader,
): Promise<void> {
    const records = await Promise.all(
        previous.map(async (source) => ({
            admission: (await sourceExecutionProjection(source)).api,
            publishedAt: source.release.publishedAt,
        })),
    );
    const ancestry = new Map([...previous, candidate].map((source) => [source.digest, source]));
    for (const source of [...ancestry.values()]) {
        let pin = source.release.extends;
        let depth = 0;
        while (pin) {
            if (++depth > 24) {
                throw new TypeError("Source evolution parent depth exceeded");
            }
            const parent = ancestry.get(pin.digest) ?? (await reader.get(pin.sourceId, pin.version));
            if (!parent || parent.digest !== pin.digest) {
                throw new TypeError("Source evolution requires exact parent history");
            }
            ancestry.set(parent.digest, parent);
            if (ancestry.size > 4096) {
                throw new TypeError("Source evolution ancestry exceeds its bound");
            }
            pin = parent.release.extends;
        }
    }
    verifyEvolution(
        (await sourceExecutionProjection(candidate)).api.release,
        records,
        DEFAULT_RELEASE_LIMITS,
        await Promise.all(
            [...ancestry.values()].map(async (source) => ({
                admission: (await sourceExecutionProjection(source)).api,
                publishedAt: source.release.publishedAt,
            })),
        ),
    );
    const versions = [...previous, candidate].sort((a, b) => compareSemVer(a.release.version, b.release.version));
    const index = versions.indexOf(candidate);
    for (const [before, after] of [
        [versions[index - 1], candidate],
        [candidate, versions[index + 1]],
    ] as const) {
        if (before && after && !compareSourceReleases(before, after).api.validEvolution) {
            throw new TypeError("Source API evolution is incompatible with its published history");
        }
    }
}

export function sourceCoordinate(source: AdmittedSourceRelease): string {
    return `${source.release.sourceId}\0${source.release.version}`;
}

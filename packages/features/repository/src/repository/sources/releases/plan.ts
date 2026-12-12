import { compareSemVer } from "@bernouy/ulvia-sources/language/compatibility";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { admitSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { satisfiesVersionRange, parseVersionRange } from "@bernouy/ulvia-sources/execution";
import type { SourceCatalogue } from "./interfaces";
import { assertSourceEvolution, sourceCoordinate } from "./evolution";

/** Resolve and validate the complete batch before the caller writes its first artifact. */
export async function planSourcePublications(catalogue: SourceCatalogue, candidates: readonly AdmittedSourceRelease[]) {
    if (candidates.length > 256) {
        throw new TypeError("Source publication batch exceeds its bound");
    }
    const ordered = [...candidates].sort((a, b) => compareSemVer(a.release.version, b.release.version));
    const pending = new Map<string, AdmittedSourceRelease>();
    for (const candidate of ordered) {
        sourceExecutionProjection(candidate);
        const key = sourceCoordinate(candidate);
        if (pending.has(key)) {
            throw new TypeError("Duplicate source publication coordinate");
        }
        pending.set(key, candidate);
    }
    const verified = new Map<string, AdmittedSourceRelease>();
    const visiting = new Set<string>();
    const result: AdmittedSourceRelease[] = [];
    const history = new Map<string, readonly AdmittedSourceRelease[]>();
    async function versions(id: string) {
        if (!history.has(id)) {
            const entries = [];
            let after: string | undefined;
            do {
                const page = await catalogue.page({ sourceId: id, limit: 100, after });
                entries.push(...page.items);
                if (entries.length > 4096) {
                    throw new TypeError("Source publication history budget exceeded");
                }
                after = page.nextCursor;
            } while (after);
            history.set(id, entries);
        }
        const stored = history.get(id)!;
        return [
            ...stored,
            ...[...verified.values()].filter(
                (source) => source.release.sourceId === id && !stored.some((record) => record.digest === source.digest),
            ),
        ];
    }
    async function offers(source: AdmittedSourceRelease, capability: string, lineage: Set<string>): Promise<boolean> {
        const key = sourceCoordinate(source);
        if (lineage.size >= 24 || lineage.has(key)) {
            throw new TypeError("Cyclic source requirement witness lineage");
        }
        if (source.release.capabilities.some(({ id }) => id === capability)) {
            return true;
        }
        const pin = source.release.extends;
        if (!pin) {
            return false;
        }
        const parent =
            pending.get(`${pin.sourceId}\0${pin.version}`) ?? (await catalogue.get(pin.sourceId, pin.version));
        return !!parent && parent.digest === pin.digest && offers(parent, capability, new Set(lineage).add(key));
    }
    async function visit(candidate: AdmittedSourceRelease): Promise<AdmittedSourceRelease> {
        const key = sourceCoordinate(candidate);
        if (verified.has(key)) {
            return verified.get(key)!;
        }
        if (visiting.has(key)) {
            throw new TypeError("Cyclic source publication dependencies");
        }
        visiting.add(key);
        // Evolution history must be checked from oldest to newest, even when a dependency visits a newer pin first.
        for (const previous of ordered) {
            if (
                previous.release.sourceId === candidate.release.sourceId &&
                compareSemVer(previous.release.version, candidate.release.version) < 0
            ) {
                await visit(previous);
            }
        }
        const reader = {
            get: async (id: string, version: string): Promise<AdmittedSourceRelease | null> => {
                const input = pending.get(`${id}\0${version}`);
                return input ? visit(input) : catalogue.get(id, version);
            },
        };
        const existing = await catalogue.get(candidate.release.sourceId, candidate.release.version);
        if (existing && existing.digest !== candidate.digest) {
            throw new TypeError("Immutable source publication coordinate differs");
        }
        const replay = existing?.digest === candidate.digest;
        const parentPin = candidate.release.extends;
        if (
            !replay &&
            parentPin &&
            catalogue.isAvailable &&
            !(await catalogue.isAvailable(parentPin.sourceId, parentPin.version))
        ) {
            throw new TypeError("Parent Source is withdrawn from new publications");
        }
        for (const requirement of replay ? [] : candidate.release.requires) {
            const available = [...pending.values(), ...(await versions(requirement.sourceId))].filter(
                ({ release }) =>
                    release.sourceId === requirement.sourceId &&
                    satisfiesVersionRange(
                        release.version,
                        parseVersionRange(requirement.versionRange, "$.requires.versionRange"),
                    ),
            );
            const witnesses = await Promise.all(
                available.map(async (target) => {
                    if (
                        catalogue.isAvailable &&
                        !(await catalogue.isAvailable(target.release.sourceId, target.release.version))
                    ) {
                        return null;
                    }
                    return (await offers(target, requirement.capabilityId, new Set())) ? target : null;
                }),
            );
            const target = witnesses.find((entry) => entry !== null);
            if (!target) {
                if (requirement.optional) {
                    continue;
                }
                throw new TypeError(
                    `Source requirement is unavailable: ${requirement.sourceId}:${requirement.capabilityId}`,
                );
            }
            const input = pending.get(sourceCoordinate(target));
            if (input && sourceCoordinate(input) !== key) {
                await visit(input);
            }
        }
        const admission = await admitSourceReleaseJson(
            candidate.canonicalJson,
            reader,
            [...(candidate.documentationAssets ?? []), ...(candidate.fixtureAssets ?? [])],
            candidate.digest,
        );
        const previous = await versions(admission.release.sourceId);
        const exact = previous.find(({ release }) => release.version === admission.release.version);
        if (exact && exact.digest !== admission.digest) {
            throw new TypeError("Immutable source publication coordinate differs");
        }
        if (!exact) {
            await assertSourceEvolution(previous, admission, reader);
        }
        visiting.delete(key);
        verified.set(key, admission);
        result.push(admission);
        return admission;
    }
    for (const candidate of ordered) {
        await visit(candidate);
    }
    return result;
}

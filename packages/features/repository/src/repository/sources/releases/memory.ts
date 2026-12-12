import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { planSourcePublications } from "./plan";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";
import type { SourceCatalogue } from "./interfaces";
import { sourceCoordinate } from "./evolution";

export class InMemorySourceCatalogue implements SourceCatalogue {
    private readonly releases = new Map<string, AdmittedSourceRelease>();

    async revision() {
        return JSON.stringify([...this.releases.values()].map(({ digest }) => digest).sort());
    }
    async findByApiDigest(digest: string) {
        for (const source of this.releases.values()) {
            if ((await sourceExecutionProjection(source)).api.digest === digest) {
                return source;
            }
        }
        return null;
    }

    async get(sourceId: string, version: string): Promise<AdmittedSourceRelease | null> {
        return this.releases.get(`${sourceId}\0${version}`) ?? null;
    }

    async publish(source: AdmittedSourceRelease) {
        const [admission] = await planSourcePublications(this, [source]);
        if (!admission) {
            throw new TypeError("Source publication plan is empty");
        }
        const key = sourceCoordinate(admission);
        const previous = this.releases.get(key);
        if (previous) {
            if (previous.digest !== admission.digest) {
                throw new TypeError("Immutable source coordinate already has different bytes");
            }
            return { added: false, admission: previous };
        }
        this.releases.set(key, admission);
        return { added: true, admission };
    }

    async page(input: { sourceId?: string; after?: string; limit: number }) {
        if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100) {
            throw new TypeError("Invalid source catalogue page size");
        }
        const ordered = [...this.releases.values()]
            .filter(({ release }) => !input.sourceId || release.sourceId === input.sourceId)
            .sort((a, b) =>
                sourceCoordinate(a) < sourceCoordinate(b) ? -1 : sourceCoordinate(a) > sourceCoordinate(b) ? 1 : 0,
            )
            .filter((entry) => !input.after || sourceCoordinate(entry) > input.after);
        const items = ordered.slice(0, input.limit);
        return { items, ...(ordered.length > items.length ? { nextCursor: sourceCoordinate(items.at(-1)!) } : {}) };
    }

    async readAsset(digest: ReleaseDigest, assetId: string): Promise<Blob | null> {
        const source = [...this.releases.values()].find((entry) => entry.digest === digest);
        return (
            [...(source?.documentationAssets ?? []), ...(source?.fixtureAssets ?? [])].find(({ id }) => id === assetId)
                ?.bytes ?? null
        );
    }
}

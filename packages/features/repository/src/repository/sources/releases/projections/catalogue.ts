import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type { ReleaseCatalogue } from "repository/contracts/interfaces/ReleaseCatalogue";
import type { SourceCatalogue } from "../interfaces";

/** Private API views derive exclusively from admitted Sources; no independent publication is possible. */
export class SourceApiCatalogue implements ReleaseCatalogue {
    constructor(private readonly sources: SourceCatalogue) {}
    revision() {
        return this.sources.revision();
    }
    async get(id: string, version: string) {
        const source = await this.sources.get(id, version);
        return source ? this.record(source) : null;
    }
    async findByDigest(digest: string) {
        const source = await this.sources.findByApiDigest(digest);
        return source ? this.record(source) : null;
    }
    async list(id?: string) {
        const result = [];
        let after: string | undefined;
        do {
            const page = await this.sources.page({ sourceId: id, limit: 100, after });
            result.push(...(await Promise.all(page.items.map((source) => this.record(source)))));
            if (result.length > 4096) {
                throw new TypeError("Source API inventory exceeds its bound");
            }
            after = page.nextCursor;
        } while (after);
        return result;
    }
    async publish(api: AdmittedContractRelease) {
        const source = await this.sources.get(api.release.contractId, api.release.version);
        if (
            !source ||
            (await sourceExecutionProjection(source)).api.canonicalJson !== api.canonicalJson ||
            (await sourceExecutionProjection(source)).api.digest !== api.digest
        ) {
            throw new TypeError("Publish the complete admitted Source before importing its execution view");
        }
        return this.record(source);
    }
    private async record(source: AdmittedSourceRelease) {
        const available =
            !this.sources.isAvailable ||
            (await this.sources.isAvailable(source.release.sourceId, source.release.version));
        return Object.freeze({
            ...(await record(source)),
            ...(!available ? { yank: { reason: "Source is withdrawn from new selections" } } : {}),
        });
    }
    async readDocumentation(digest: string, path: string) {
        const source = await this.sources.findByApiDigest(digest);
        return source ? this.sources.readAsset(source.digest, `docs/${path}`) : null;
    }
    async setDeprecation(): Promise<never> {
        throw new TypeError("Execution projections cannot mutate Source metadata");
    }
    async setYank(): Promise<never> {
        throw new TypeError("Execution projections cannot mutate Source metadata");
    }
}
async function record(source: AdmittedSourceRelease) {
    return Object.freeze({
        admission: (await sourceExecutionProjection(source)).api,
        publishedAt: source.release.publishedAt,
    });
}

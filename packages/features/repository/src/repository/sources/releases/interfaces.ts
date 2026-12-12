import type { AdmittedSourceRelease, SourceReleaseReader } from "@bernouy/ulvia-sources";
import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";

export interface SourceCatalogue extends SourceReleaseReader {
    revision(): Promise<string>;
    isAvailable?(sourceId: string, version: string): Promise<boolean>;
    findByApiDigest(digest: string): Promise<AdmittedSourceRelease | null>;
    publish(source: AdmittedSourceRelease): Promise<{ added: boolean; admission: AdmittedSourceRelease }>;
    page(input: { sourceId?: string; after?: string; limit: number }): Promise<{
        items: readonly AdmittedSourceRelease[];
        nextCursor?: string;
    }>;
    readAsset(digest: ReleaseDigest, assetId: string): Promise<Blob | null>;
}

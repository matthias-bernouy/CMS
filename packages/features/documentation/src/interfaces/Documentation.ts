import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";
import type { SourceRelease } from "@bernouy/ulvia-sources";

export interface DocumentationReference {
    readonly contractId: string;
    readonly releaseDigest: ReleaseDigest;
    readonly path: string;
}
export interface DocumentationScope {
    readonly revision: string;
    readonly releases: readonly DocumentationRelease[];
}
/** Host-verified immutable descriptions; documentation needs no executable or synthetic admission. */
export type DocumentationRelease = Pick<SourceRelease, "sourceId" | "version" | "documentation" | "capabilities"> & {
    readonly digest: ReleaseDigest;
};
export interface DocumentationSource {
    resolve(): Promise<DocumentationScope>;
    isCurrent(revision: string): Promise<boolean>;
    read(reference: DocumentationReference): Promise<Blob | null>;
}
export type { Embeddings as DocumentationEmbeddings } from "@bernouy/text-search";
export type { VectorStore as DocumentationVectorStore } from "@bernouy/text-search";
export interface DocumentationChunk {
    readonly reference: DocumentationReference;
    readonly version: string;
    readonly title: string;
    readonly heading: string;
    readonly content: string;
    readonly offset: number;
    readonly capabilities: readonly string[];
}

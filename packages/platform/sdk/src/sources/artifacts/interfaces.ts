import type { SourceRequirement, SourceDelegationPolicy } from "@bernouy/ulvia-sources";

/** Code-owned linkage proof; installed catalogue descriptions cannot supply executable support. */
export interface SourceImplementationArtifact {
    readonly kind: "ulvia-sdk-source-runtime/v1";
    readonly sources: readonly { readonly canonicalJson: string; readonly digest: string }[];
    readonly implementations: readonly {
        readonly sourceId: string;
        readonly version: string;
        readonly sourceDigest: string;
        readonly apiDigest: string;
        readonly requires: readonly SourceRequirement[];
        readonly delegation?: SourceDelegationPolicy;
    }[];
}

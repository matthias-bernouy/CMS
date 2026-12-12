import type { ImplementationOptions } from "ulvia-sdk/interfaces/providers";

/** Code-owned linkage proof; installed catalogue descriptions cannot supply executable support. */
export interface SourceImplementationArtifact {
    readonly kind: "ulvia-sdk-source-runtime/v1";
    readonly sources: readonly { readonly canonicalJson: string; readonly digest: string }[];
    readonly implementations: readonly (ImplementationOptions & {
        readonly sourceId: string;
        readonly version: string;
        readonly sourceDigest: string;
        readonly apiDigest: string;
        readonly requires: NonNullable<ImplementationOptions["requires"]>;
    })[];
}

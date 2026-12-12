import type { ContractRelease, ReleaseDigest } from "@bernouy/ulvia-sources/language";
import type { ProviderManifest, ProviderDelegationPolicy } from "@bernouy/ulvia-sources/execution";

export interface SourceReference {
    readonly sourceId: string;
    readonly version: string;
    readonly digest: ReleaseDigest;
}

export interface SourceRequirement {
    readonly sourceId: string;
    readonly capabilityId: string;
    readonly versionRange: string;
    readonly optional: boolean;
}

export type SourceConnection = Pick<
    ProviderManifest,
    "buildVersionRange" | "configuration" | "credentialSlots" | "endpoint" | "links" | "dataPolicy" | "recovery"
>;

/** One immutable public artifact; execution is supplied and approved separately. */
export interface SourceRelease extends Omit<ContractRelease, "contractId" | "kind" | "protocol" | "extends"> {
    readonly kind: "source";
    readonly protocol: "ulvia-source/v1";
    readonly sourceId: string;
    readonly hostname: string;
    readonly publishedAt: string;
    readonly extends?: SourceReference;
    readonly connection?: SourceConnection;
    readonly requires: readonly SourceRequirement[];
    readonly delegation?: ProviderDelegationPolicy;
}

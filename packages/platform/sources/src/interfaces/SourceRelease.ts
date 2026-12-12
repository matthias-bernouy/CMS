import type { CapabilityApi, ReleaseDigest } from "@bernouy/ulvia-sources/language";
import type { ConnectionPolicy, ProviderDelegationPolicy } from "@bernouy/ulvia-sources/execution";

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

export type SourceConnection = ConnectionPolicy;

/** One immutable public artifact; execution is supplied and approved separately. */
export interface SourceRelease extends CapabilityApi {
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

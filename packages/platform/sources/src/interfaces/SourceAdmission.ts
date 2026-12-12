import type { ProviderManifest } from "@bernouy/ulvia-sources/execution";
import type { ReleaseDigest, VerifiedFixtureAsset, AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type { SourceRelease } from "./SourceRelease";

export interface AdmittedSourceRelease {
    readonly kind: "admitted-source-release";
    readonly release: SourceRelease;
    readonly canonicalJson: string;
    readonly digest: ReleaseDigest;
    readonly fixtureAssets?: readonly VerifiedFixtureAsset[];
    readonly documentationAssets?: readonly VerifiedFixtureAsset[];
}

export interface SourceReleaseReader {
    get(sourceId: string, version: string): Promise<AdmittedSourceRelease | null>;
}

export interface SourceExecutionProjection {
    readonly api: AdmittedContractRelease;
    readonly provider?: ProviderManifest;
}

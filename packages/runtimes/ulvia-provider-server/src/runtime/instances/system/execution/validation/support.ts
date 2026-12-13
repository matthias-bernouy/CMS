import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import supported from "../../../../../../dist/generated/supported-releases.json";

export type ExecutionRelease = Readonly<{ contractId: string; version: string; digest: string }>;
export type SourceExecutionRelease = Readonly<{ sourceId: string; version: string; digest: string }>;
export type ExecutionSupportDefinition = Readonly<{
    providerId: string;
    buildVersion: string;
    buildDigest?: string;
    releases: readonly ExecutionRelease[];
    sources?: readonly SourceExecutionRelease[];
}>;
export type ExecutionPlan = Readonly<{
    format?: "ulvia-source/v1";
    sources?: readonly SourceExecutionRelease[];
    manifest: Readonly<{ providerId: string; version: string; digest: string }>;
    contracts: readonly ExecutionRelease[];
}>;

/** A safe machine-readable refusal for an exact release absent from the implementation matrix. */
export class UnsupportedExecutionReleaseError extends Error {}

/** Explicit implementation evidence; recipes and installed state cannot expand this set. */
export class ProviderExecutionSupport {
    readonly providerId: string;
    readonly buildVersion: string;
    readonly buildDigest: string | undefined;
    readonly releases: readonly ExecutionRelease[];
    private readonly keys: ReadonlySet<string>;

    readonly sources: readonly SourceExecutionRelease[];

    constructor(definition: ExecutionSupportDefinition = supported) {
        const snapshot = deepFreeze(structuredClone(definition));
        this.providerId = snapshot.providerId;
        this.buildVersion = snapshot.buildVersion;
        this.buildDigest = snapshot.buildDigest;
        this.releases = snapshot.releases;
        this.sources = snapshot.sources ?? [];
        this.keys = new Set(snapshot.releases.map(releaseKey));
        if (!this.keys.size || this.keys.size !== snapshot.releases.length || this.keys.size > 128) {
            throw new Error("Invalid Provider implementation support matrix");
        }
    }

    assertSource(pin: SourceExecutionRelease, location: string): void {
        if (
            !this.sources.some(
                (source) =>
                    source.sourceId === pin.sourceId && source.version === pin.version && source.digest === pin.digest,
            )
        ) {
            throw new UnsupportedExecutionReleaseError(
                `Unsupported exact source: ${pin.sourceId}@${pin.version} required by ${location}`,
            );
        }
    }

    assert(release: ExecutionRelease, location: string): void {
        if (!this.keys.has(releaseKey(release))) {
            throw new UnsupportedExecutionReleaseError(
                `Provider build does not support ${release.contractId}@${release.version} required by ${location}`,
            );
        }
    }
}

function releaseKey(pin: ExecutionRelease): string {
    return `${pin.contractId}\0${pin.version}\0${pin.digest}`;
}

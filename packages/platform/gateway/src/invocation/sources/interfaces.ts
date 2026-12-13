import type {
    AdmittedSourceRelease,
    ResolvedSource,
    SourceReference,
    SourceReleaseReader,
} from "@bernouy/ulvia-sources";
import type {
    SourceScope,
    SourceSelection,
    SourceSelectionStateHead,
    SourceCapabilityGrants,
    StoredSourceInstallation,
    SourceSelectionReader,
    SourceInstallationAuthorityReader,
} from "@bernouy/ulvia-sources/runtime";

export interface SourceMetadataEntry {
    readonly source: AdmittedSourceRelease;
    readonly resolved: ResolvedSource;
    /** Canonical metadata bytes, including every retained ancestor and excluding asset blobs. */
    readonly bytes: number;
}
export interface SourceMetadataCacheLimits {
    readonly maxEntries: number;
    readonly maxBytes: number;
    readonly maxPending: number;
}
export interface SourceGatewayRoute extends SourceScope {
    readonly source: AdmittedSourceRelease;
    readonly requested: SourceReference;
    readonly capabilities: ResolvedSource["capabilities"];
    readonly selection: SourceSelection;
    readonly installation: StoredSourceInstallation;
    readonly selectionState: SourceSelectionStateHead;
    readonly grants: SourceCapabilityGrants;
}
/** Selected API metadata only. It carries no installation, transport credentials, readiness or execution grant. */
export interface SelectedSourceApi extends SourceScope {
    readonly requested: SourceReference;
    readonly capabilities: ResolvedSource["capabilities"];
    readonly events: ResolvedSource["events"];
    readonly selectionState: SourceSelectionStateHead;
}
export interface SourceGatewayRouteResolver {
    resolve(scope: SourceScope, sourceId: string): Promise<SourceGatewayRoute | null>;
    isCurrent(route: SourceGatewayRoute): Promise<boolean>;
}
export interface SourceGatewayRouteResolverOptions {
    readonly scope: SourceScope;
    readonly sources: SourceReleaseReader;
    readonly selections: SourceSelectionReader;
    readonly installations: SourceInstallationAuthorityReader;
    readonly now?: () => string;
    readonly maxObservationAgeMs?: number;
}

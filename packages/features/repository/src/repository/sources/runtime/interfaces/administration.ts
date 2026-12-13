import type { SourceScope, SourceInstallation, SourceCapabilityGrants } from "@bernouy/ulvia-sources/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import type { SourceInstallationStore, SourceInstallationPageInput } from "./installations";
import type { SourceSelectionStore } from "./selections";

export interface SourceInstallationSummary extends SourceReference {
    readonly installationId: string;
    readonly authorityId: string;
    readonly accountId: string;
    readonly runtimeInstanceId: string;
    readonly endpoint: string;
    readonly status: SourceInstallation["status"];
    readonly revision: number;
    readonly observedAt?: string;
    readonly reportedStatus?: "ready" | "setup-required" | "unavailable";
}
export interface SourceSelectionCoordinate extends SourceReference {
    readonly installationId: string;
}
export interface SourceSelectionSummary {
    readonly revision: number;
    readonly selections: readonly SourceSelectionCoordinate[];
    readonly grants: SourceCapabilityGrants;
}
export interface SourceAdministration<Context> {
    list(
        context: Context,
        input: SourceInstallationPageInput,
    ): Promise<{ items: readonly SourceInstallationSummary[]; nextCursor?: string }>;
    get(
        context: Context,
        input: { sourceId: string; installationId: string },
    ): Promise<{ found: boolean; installation?: SourceInstallationSummary }>;
    status(
        context: Context,
        input: {
            sourceId: string;
            installationId: string;
            expectedRevision: number;
            status: SourceInstallation["status"];
        },
    ): Promise<SourceInstallationSummary>;
    selections(context: Context): Promise<SourceSelectionSummary>;
    replace(
        context: Context,
        input: {
            expectedRevision: number;
            selections: readonly (Omit<SourceSelectionCoordinate, "digest"> & { readonly digest: string })[];
            grants: SourceCapabilityGrants;
        },
    ): Promise<SourceSelectionSummary>;
}
export interface SourceAdministrationOptions<Context> {
    readonly scope: SourceScope;
    readonly installations: Pick<SourceInstallationStore, "get" | "page" | "setStatus">;
    readonly selections: Pick<SourceSelectionStore, "get" | "replace">;
    /** Must authenticate the host-verified context and recheck current administrator authority. */
    administrator(context: Context, input: unknown): Promise<void>;
    readonly protectedSources: readonly Readonly<{ sourceId: string; capabilityIds: readonly string[] }>[];
}

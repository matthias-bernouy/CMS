import type { SourceReference } from "ulvia-sources/interfaces/SourceRelease";

export interface SourceScope {
    readonly instanceId: string;
    readonly siteId: string;
}

/** Approval, identity and transport are host-owned; the remote runtime cannot assign them. */
export interface SourceInstallation extends SourceScope {
    readonly format: "ulvia-source-installation/v1";
    /** Scoped by Source identity and instance/site, never a global authorization identifier. */
    readonly id: string;
    /** Stable authority for aliases and durable command identity, separate from Source identity. */
    readonly authorityId: string;
    readonly accountId: string;
    readonly runtimeInstanceId: string;
    readonly endpoint: string;
    readonly status: "enabled" | "disabled" | "revoked";
    readonly approval: Readonly<{ source: SourceReference; approvedAt: string; approvedBy: string }>;
    readonly credentialRef: string;
    readonly gatewayCredentialRef?: string;
    readonly configuration: Readonly<Record<string, unknown>>;
    readonly createdAt: string;
    readonly updatedAt: string;
}

/** One concrete exact Source; ancestor API aliases are resolved from its verified lineage. */
export interface SourceSelection extends SourceScope, SourceReference {
    readonly installationId: string;
}

/** Untrusted readiness observation. Build metadata never adds approval or execution authority. */
export interface SourceRuntimeReport {
    readonly protocol: "ulvia-source-runtime/v1";
    readonly source: SourceReference;
    readonly instanceId: string;
    readonly account: Readonly<{ id: string; label: string }>;
    readonly build: Readonly<{ version: string; digest: string }>;
    readonly status: "ready" | "setup-required" | "unavailable";
}

export interface SourceRuntimeObservation {
    readonly observedAt: string;
    readonly report: SourceRuntimeReport;
}

export interface SourceInstallationReference extends SourceScope {
    readonly sourceId: string;
    readonly installationId: string;
}

export interface StoredSourceInstallation {
    readonly installation: SourceInstallation;
    /** Changes on every mutation, including observations. */
    readonly revision: number;
    /** Installation state only; an observation refresh cannot change authority. */
    readonly authorityDigest: string;
    readonly observation?: SourceRuntimeObservation;
}

export interface SourceInstallationReader {
    get(reference: SourceInstallationReference): Promise<StoredSourceInstallation | null>;
}
export interface SourceInstallationAuthority {
    readonly reference: SourceInstallationReference;
    readonly authorityDigest: string | null;
    readonly revision: number | null;
}
export interface SourceInstallationAuthorityReader extends SourceInstallationReader {
    authorityState(references: readonly SourceInstallationReference[]): Promise<readonly SourceInstallationAuthority[]>;
}

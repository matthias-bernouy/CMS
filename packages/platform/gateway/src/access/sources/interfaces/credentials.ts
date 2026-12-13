import type { SourceInstallationReference } from "@bernouy/ulvia-sources/runtime";

export type SourceCredentialDirection = "forward" | "return";
export interface SourceCredentialIdentity extends SourceInstallationReference {
    readonly direction: SourceCredentialDirection;
    readonly credentialRef: string;
}
export interface SourceCredentialState {
    readonly format: "ulvia-source-credential/v1";
    readonly identity: SourceCredentialIdentity;
    readonly revision: number;
    readonly status: "active" | "revoked";
    readonly keyId: string;
    readonly fingerprint: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}
export interface SourceCredentialMaterial extends SourceCredentialState {
    readonly status: "active";
    readonly secret: string;
}
/** Host-only lifecycle. Credentials authenticate no actor or installation without separate current authority checks. */
export interface SourceCredentialStore {
    create(value: Readonly<{ identity: SourceCredentialIdentity; secret: string }>): Promise<SourceCredentialState>;
    read(identity: SourceCredentialIdentity): Promise<SourceCredentialMaterial | null>;
    state(identity: SourceCredentialIdentity): Promise<SourceCredentialState | null>;
    findByKeyId(direction: SourceCredentialDirection, keyId: string): Promise<SourceCredentialMaterial | null>;
    activeStateByKeyId(
        direction: SourceCredentialDirection,
        keyId: string,
    ): Promise<Omit<SourceCredentialMaterial, "secret"> | null>;
    revoke(identity: SourceCredentialIdentity, expectedRevision: number): Promise<SourceCredentialState>;
}

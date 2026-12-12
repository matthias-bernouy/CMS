export interface SourceInstallationDocument {
    readonly _id: string;
    readonly instanceId: string;
    readonly siteId: string;
    readonly sourceId: string;
    readonly installationId: string;
    readonly revision: number;
    readonly authorityDigest: string;
    readonly bytes: number;
    readonly canonicalJson: string;
}
export type SourceInstallationHeader = Omit<SourceInstallationDocument, "canonicalJson">;

import type { SourceReference } from "@bernouy/ulvia-sources";
import type {
    SourceScope,
    SourceInstallation,
    SourceInstallationReference,
    SourceInstallationReader,
    StoredSourceInstallation,
    SourceInstallationAuthority,
} from "@bernouy/ulvia-sources/runtime";

export interface SourceInstallationCandidate
    extends Omit<SourceInstallation, "format" | "status" | "approval" | "createdAt" | "updatedAt"> {
    readonly source: SourceReference;
}
export interface SourceApprovalCommand {
    readonly candidate: SourceInstallationCandidate;
    readonly report: unknown;
    readonly preparedAt: string;
    readonly approvedBy: string;
}
export interface SourceInstallationPageInput {
    readonly sourceId?: string;
    readonly after?: string;
    readonly limit: number;
}
export interface SourceInstallationPage {
    readonly items: readonly StoredSourceInstallation[];
    readonly nextCursor?: string;
}
export type { SourceInstallationAuthority } from "@bernouy/ulvia-sources/runtime";
/** Host authorization remains mandatory. This service is permanently bound to one instance/site. */
export interface SourceInstallationStore extends SourceInstallationReader {
    readonly scope: SourceScope;
    authorityState(references: readonly SourceInstallationReference[]): Promise<readonly SourceInstallationAuthority[]>;
    approve(command: SourceApprovalCommand, beforeCommit?: () => Promise<void>): Promise<StoredSourceInstallation>;
    reapprove(
        reference: SourceInstallationReference,
        revision: number,
        command: SourceApprovalCommand,
        beforeCommit?: () => Promise<void>,
    ): Promise<StoredSourceInstallation>;
    setStatus(
        reference: SourceInstallationReference,
        revision: number,
        status: SourceInstallation["status"],
        beforeCommit?: () => Promise<void>,
    ): Promise<StoredSourceInstallation>;
    recordObservation(
        reference: SourceInstallationReference,
        revision: number,
        report: unknown,
    ): Promise<StoredSourceInstallation>;
    page(input: SourceInstallationPageInput): Promise<SourceInstallationPage>;
}

export interface SourceInstallationRecords {
    authorityState(references: readonly SourceInstallationReference[]): Promise<readonly SourceInstallationAuthority[]>;
    get(reference: SourceInstallationReference): Promise<StoredSourceInstallation | null>;
    insert(value: StoredSourceInstallation): Promise<boolean>;
    replace(
        reference: SourceInstallationReference,
        revision: number,
        value: StoredSourceInstallation,
    ): Promise<boolean>;
    page(scope: SourceScope, input: SourceInstallationPageInput): Promise<SourceInstallationPage>;
}

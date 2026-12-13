import { compareSourceReleases } from "@bernouy/ulvia-sources";
import type { SourceReference } from "@bernouy/ulvia-sources";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { compareSemVer } from "@bernouy/ulvia-sources/language/compatibility";
import type {
    SourceScope,
    SourceInstallation,
    SourceInstallationReference,
    SourceSelectionCatalogue,
    StoredSourceInstallation,
} from "@bernouy/ulvia-sources/runtime";
import {
    assertSourceScope,
    parseSourceInstallationReference,
    parseSourceRuntimeReport,
    validateSourceRuntimeReport,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type {
    SourceInstallationStore,
    SourceInstallationRecords,
    SourceApprovalCommand,
    SourceInstallationPageInput,
} from "../interfaces/installations";
import { captureSourceApproval, prepareSourceApproval } from "./approval";
import { sourceAuthorityReferences, sourceAuthorityState } from "./authority";
import { installationRecord, installationReference, referenceKey, timestamp, assertMutable } from "./state";

/** Trusted command boundary; the composition root binds scope and authorizes every action. */
export class SourceInstallations implements SourceInstallationStore {
    readonly scope: SourceScope;
    constructor(
        scope: SourceScope,
        private readonly records: SourceInstallationRecords,
        private readonly catalogue: SourceSelectionCatalogue,
        private readonly clock: () => string,
    ) {
        assertSourceScope(scope, scope);
        this.scope = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
    }
    get(value: SourceInstallationReference) {
        const reference = parseSourceInstallationReference(value);
        assertSourceScope(reference, this.scope);
        return this.records.get(reference);
    }
    authorityState(values: readonly SourceInstallationReference[]) {
        const references = sourceAuthorityReferences(this.scope, values);
        return this.records.authorityState(references).then((value) => sourceAuthorityState(references, value));
    }
    page(input: SourceInstallationPageInput) {
        return this.records.page(this.scope, input);
    }
    async approve(value: SourceApprovalCommand, beforeCommit?: () => Promise<void>) {
        const command = captureSourceApproval(value);
        assertSourceScope(command.installation, this.scope);
        const reference = installationReference(command.installation);
        if (await this.get(reference)) {
            throw new Error("SOURCE_INSTALLATION_ALREADY_EXISTS");
        }
        const proposal = await prepareSourceApproval(command, this.catalogue, this.clock);
        const record = await installationRecord(proposal.installation, 1, proposal.observation);
        await beforeCommit?.();
        if (!(await this.records.insert(record))) {
            throw new Error("SOURCE_INSTALLATION_ALREADY_EXISTS");
        }
        return record;
    }
    async reapprove(
        input: SourceInstallationReference,
        revision: number,
        value: SourceApprovalCommand,
        beforeCommit?: () => Promise<void>,
    ) {
        const reference = parseSourceInstallationReference(input);
        const command = captureSourceApproval(value);
        assertSourceScope(command.installation, this.scope);
        const previous = await this.current(reference, revision);
        for (const field of ["id", "instanceId", "siteId", "authorityId", "accountId", "runtimeInstanceId"] as const) {
            if (previous.installation[field] !== command.installation[field]) {
                throw new Error("SOURCE_CONNECTION_IDENTITY_CHANGED");
            }
        }
        if (
            canonicalizeIJson(previous.installation.approval.source) !==
            canonicalizeIJson(command.installation.approval.source)
        ) {
            throw new Error("SOURCE_RELEASE_REQUIRES_REVIEWED_UPGRADE");
        }
        const proposal = await prepareSourceApproval(command, this.catalogue, this.clock, previous.installation);
        assertMutable(previous, revision, proposal.installation.updatedAt);
        const record = await installationRecord(proposal.installation, revision + 1, proposal.observation);
        await beforeCommit?.();
        return this.replace(reference, revision, record);
    }
    /** Only the reviewed transition can move a pin. Connection, account, keys and status stay unchanged. */
    async upgrade(
        input: SourceInstallationReference,
        revision: number,
        expected: SourceReference,
        value: SourceApprovalCommand,
        beforeCommit: () => Promise<void>,
    ) {
        const reference = parseSourceInstallationReference(input);
        const pin = parseSourceReference(expected);
        const command = captureSourceApproval(value);
        assertSourceScope(command.installation, this.scope);
        const next = command.installation.approval.source;
        if (
            typeof beforeCommit !== "function" ||
            next.sourceId !== pin.sourceId ||
            reference.sourceId !== pin.sourceId ||
            compareSemVer(next.version, pin.version) <= 0 ||
            command.report.status !== "ready"
        ) {
            throw new Error("SOURCE_UPGRADE_INVALID");
        }
        const previous = await this.current(reference, revision);
        const connection = (row: SourceInstallation) => {
            const { approval, status, createdAt, updatedAt, ...fields } = row;
            return canonicalizeIJson(fields);
        };
        if (
            canonicalizeIJson(previous.installation.approval.source) !== canonicalizeIJson(pin) ||
            connection(previous.installation) !== connection(command.installation)
        ) {
            throw new Error("SOURCE_UPGRADE_IDENTITY_CHANGED");
        }
        const oldRelease = await this.catalogue.get(pin.sourceId, pin.version);
        const newRelease = await this.catalogue.get(next.sourceId, next.version);
        if (!oldRelease || oldRelease.digest !== pin.digest || !newRelease || newRelease.digest !== next.digest) {
            throw new Error("SOURCE_UPGRADE_RELEASE_UNAVAILABLE");
        }
        const { api } = compareSourceReleases(oldRelease, newRelease);
        if (!api.validEvolution || !api.consumerCompatible) {
            throw new Error("SOURCE_UPGRADE_INCOMPATIBLE");
        }
        const proposal = await prepareSourceApproval(command, this.catalogue, this.clock, previous.installation);
        assertMutable(previous, revision, proposal.installation.updatedAt);
        const record = await installationRecord(proposal.installation, revision + 1, proposal.observation);
        await beforeCommit();
        return this.replace(reference, revision, record);
    }
    async setStatus(
        input: SourceInstallationReference,
        revision: number,
        status: SourceInstallation["status"],
        beforeCommit?: () => Promise<void>,
    ) {
        const reference = parseSourceInstallationReference(input);
        const previous = await this.current(reference, revision);
        const now = timestamp(this.clock());
        assertMutable(previous, revision, now);
        const next = await installationRecord(
            { ...previous.installation, status, updatedAt: now },
            revision + 1,
            previous.observation,
        );
        await beforeCommit?.();
        return this.replace(reference, revision, next);
    }
    async recordObservation(input: SourceInstallationReference, revision: number, value: unknown) {
        const reference = parseSourceInstallationReference(input);
        const report = parseSourceRuntimeReport(value);
        const previous = await this.current(reference, revision);
        const pin = previous.installation.approval.source;
        const source = await this.catalogue.get(pin.sourceId, pin.version);
        if (!source) {
            throw new Error("SOURCE_APPROVED_RELEASE_UNAVAILABLE");
        }
        validateSourceRuntimeReport(report, previous.installation, source);
        const now = timestamp(this.clock());
        assertMutable(previous, revision, now);
        return this.replace(
            reference,
            revision,
            await installationRecord(previous.installation, revision + 1, { observedAt: now, report }),
        );
    }
    private async current(reference: SourceInstallationReference, revision: number): Promise<StoredSourceInstallation> {
        const previous = await this.get(reference);
        if (!previous) {
            throw new Error("SOURCE_INSTALLATION_NOT_FOUND");
        }
        assertMutable(previous, revision, timestamp(this.clock()));
        return previous;
    }
    private async replace(reference: SourceInstallationReference, revision: number, value: StoredSourceInstallation) {
        if (referenceKey(installationReference(value.installation)) !== referenceKey(reference)) {
            throw new Error("SOURCE_CONNECTION_IDENTITY_CHANGED");
        }
        if (!(await this.records.replace(reference, revision, value))) {
            throw new Error("SOURCE_REVISION_CONFLICT");
        }
        return value;
    }
}

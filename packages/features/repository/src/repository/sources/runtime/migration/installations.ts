import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceScope, SourceInstallation } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope, validateSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceInstallationRecords } from "../interfaces/installations";
import { installationRecord, installationReference, timestamp } from "../core/state";

/** Offline reviewed adoption of current-format state, with no predecessor reader or fabricated observation. */
export class SourceInstallationMigration {
    readonly #scope;
    readonly #records;
    constructor(
        scope: SourceScope,
        records: Pick<SourceInstallationRecords, "get" | "insert">,
        private readonly clock: () => string,
    ) {
        assertSourceScope(scope, scope);
        this.#scope = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
        this.#records = Object.freeze({ get: records.get.bind(records), insert: records.insert.bind(records) });
    }

    /** Caller owns the offline checkpoint, complete reviewed plan and authorization. Never mount as an approval capability. */
    async adopt(value: SourceInstallation, source: AdmittedSourceRelease) {
        const installation = validateSourceInstallation(value, source);
        assertSourceScope(installation, this.#scope);
        if (
            Date.parse(installation.approval.approvedAt) < Date.parse(source.release.publishedAt) ||
            Date.parse(installation.updatedAt) > Date.parse(timestamp(this.clock()))
        ) {
            throw new Error("SOURCE_INSTALLATION_MIGRATION_TIMESTAMP_INVALID");
        }
        const record = await installationRecord(installation, 1);
        const reference = installationReference(installation);
        const before = await this.#records.get(reference);
        if (!before && (await this.#records.insert(record))) {
            return record;
        }
        const current = before ?? (await this.#records.get(reference));
        if (!current || canonicalizeIJson(current) !== canonicalizeIJson(record)) {
            // Observation, mutation, revocation and differing intentions all prohibit a migration overwrite.
            throw new Error("SOURCE_INSTALLATION_MIGRATION_CONFLICT");
        }
        return current;
    }
}

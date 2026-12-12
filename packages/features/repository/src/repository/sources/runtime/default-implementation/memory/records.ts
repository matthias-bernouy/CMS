import type { SourceInstallationRecords, SourceInstallationPageInput } from "../../interfaces/installations";
import type { SourceInstallationDocument } from "../../interfaces/documents";
import type {
    SourceScope,
    SourceInstallationReference,
    StoredSourceInstallation,
} from "@bernouy/ulvia-sources/runtime";
import {
    sourceInstallationDocument,
    readSourceInstallationDocument,
    sourceInstallationHeader,
} from "../../core/documents";
import { sourceInstallationPage } from "../../core/pagination";
import { referenceKey } from "../../core/state";

/** Revisioned semantics for tests/development; mutations become visible after complete validation. */
export class InMemorySourceInstallationRecords implements SourceInstallationRecords {
    private readonly values = new Map<string, SourceInstallationDocument>();
    async authorityState(references: readonly SourceInstallationReference[]) {
        return Object.freeze(
            references.map((reference) => {
                const row = this.values.get(referenceKey(reference));
                return Object.freeze({
                    reference,
                    authorityDigest: row ? sourceInstallationHeader(row).authorityDigest : null,
                    revision: row?.revision ?? null,
                });
            }),
        );
    }
    async get(reference: SourceInstallationReference) {
        const row = this.values.get(referenceKey(reference));
        return row ? readSourceInstallationDocument(row, reference) : null;
    }
    async insert(value: StoredSourceInstallation) {
        const row = await sourceInstallationDocument(value);
        if (this.values.has(row._id)) {
            return false;
        }
        this.values.set(row._id, row);
        return true;
    }
    async replace(reference: SourceInstallationReference, revision: number, value: StoredSourceInstallation) {
        const row = await sourceInstallationDocument(value);
        const key = referenceKey(reference);
        const current = this.values.get(key);
        if (row._id !== key || !current || current.revision !== revision || row.revision !== revision + 1) {
            return false;
        }
        this.values.set(key, row);
        return true;
    }
    async page(scope: SourceScope, input: SourceInstallationPageInput) {
        const page = sourceInstallationPage(scope, input);
        const rows = [...this.values.values()]
            .filter(
                (row) =>
                    row.instanceId === scope.instanceId &&
                    row.siteId === scope.siteId &&
                    (!page.sourceId || row.sourceId === page.sourceId) &&
                    (!page.after || row._id > page.after),
            )
            .sort((a, b) => (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
        const selected = rows.slice(0, page.limit);
        if (selected.reduce((sum, row) => sum + row.bytes, 0) > 8 * 1024 * 1024) {
            throw new TypeError("Source installation page exceeds its 8 MiB byte bound");
        }
        return {
            items: await Promise.all(selected.map((row) => readSourceInstallationDocument(row))),
            ...(rows.length > selected.length ? { nextCursor: page.cursor(selected.at(-1)!._id) } : {}),
        };
    }
}

import type { Db } from "mongodb";
import { MongoServerError } from "mongodb";
import type { SourceInstallationRecords, SourceInstallationPageInput } from "../../interfaces/installations";
import type { SourceInstallationDocument, SourceInstallationHeader } from "../../interfaces/documents";
import type {
    SourceScope,
    SourceInstallationReference,
    StoredSourceInstallation,
} from "@bernouy/ulvia-sources/runtime";
import {
    sourceInstallationDocument,
    sourceInstallationHeader,
    readSourceInstallationDocument,
} from "../../core/documents";
import { referenceKey } from "../../core/state";
import { sourceInstallationPage } from "../../core/pagination";

const HEADER = {
    _id: 1,
    instanceId: 1,
    siteId: 1,
    sourceId: 1,
    installationId: 1,
    revision: 1,
    authorityDigest: 1,
    bytes: 1,
} as const;
const BODY = { ...HEADER, canonicalJson: 1 } as const;
const boundedBody = { $eq: [{ $strLenBytes: "$canonicalJson" }, "$bytes"] };

/** Index-only preflight bounds full-body reads; every body rechecks its exact header revision and byte size. */
export class MongoSourceInstallationRecords implements SourceInstallationRecords {
    private readonly rows;
    constructor(db: Db) {
        this.rows = db.collection<SourceInstallationDocument>("cms_source_installations", {
            readPreference: "primary",
            readConcern: { level: "majority" },
            writeConcern: { w: "majority", j: true },
        });
    }
    async init() {
        await this.rows.createIndex({ instanceId: 1, siteId: 1, _id: 1 });
        await this.rows.createIndex({ instanceId: 1, siteId: 1, sourceId: 1, _id: 1 });
    }
    async authorityState(references: readonly SourceInstallationReference[]) {
        if (!references.length) {
            return [];
        }
        const rows = await this.rows
            .find(
                { $or: references.map((reference) => ({ ...reference, _id: referenceKey(reference) })) },
                { projection: HEADER },
            )
            .limit(references.length)
            .toArray();
        const found = new Map(
            rows.map((row) => {
                const header = sourceInstallationHeader(row);
                return [header._id, header];
            }),
        );
        return Object.freeze(
            references.map((reference) =>
                Object.freeze({
                    reference,
                    authorityDigest: found.get(referenceKey(reference))?.authorityDigest ?? null,
                    revision: found.get(referenceKey(reference))?.revision ?? null,
                }),
            ),
        );
    }
    async get(reference: SourceInstallationReference) {
        const filter = { ...reference, _id: referenceKey(reference) };
        for (let attempt = 0; attempt < 3; attempt++) {
            const row = await this.rows.findOne(filter, { projection: HEADER });
            if (!row) {
                return null;
            }
            const header = sourceInstallationHeader(row);
            const body = await this.rows.findOne(
                {
                    ...filter,
                    revision: header.revision,
                    bytes: header.bytes,
                    authorityDigest: header.authorityDigest,
                    $expr: boundedBody,
                },
                { projection: BODY },
            );
            if (body) {
                return readSourceInstallationDocument(body, reference);
            }
        }
        throw new Error("SOURCE_RECORD_CHANGED_OR_CORRUPT");
    }
    async insert(value: StoredSourceInstallation) {
        const row = await sourceInstallationDocument(value);
        try {
            await this.rows.insertOne(row);
            return true;
        } catch (error) {
            if (error instanceof MongoServerError && error.code === 11000) {
                return false;
            }
            throw error;
        }
    }
    async replace(reference: SourceInstallationReference, revision: number, value: StoredSourceInstallation) {
        const row = await sourceInstallationDocument(value);
        if (row._id !== referenceKey(reference) || row.revision !== revision + 1) {
            return false;
        }
        const updated = await this.rows.replaceOne({ ...reference, _id: row._id, revision }, row);
        return updated.matchedCount === 1;
    }
    async page(scope: SourceScope, input: SourceInstallationPageInput) {
        const page = sourceInstallationPage(scope, input);
        const filter = {
            ...scope,
            ...(page.sourceId ? { sourceId: page.sourceId } : {}),
            ...(page.after ? { _id: { $gt: page.after } } : {}),
        };
        const rows = await this.rows
            .find(filter, { projection: HEADER })
            .sort({ _id: 1 })
            .limit(page.limit + 1)
            .toArray();
        const selected = rows.slice(0, page.limit).map(sourceInstallationHeader);
        if (selected.reduce((total, row) => total + row.bytes, 0) > 8 * 1024 * 1024) {
            throw new TypeError("Source installation page exceeds its 8 MiB byte bound");
        }
        if (!selected.length) {
            return { items: [] };
        }
        const bodies = await this.rows
            .find(
                {
                    ...scope,
                    $or: selected.map(({ _id, revision, bytes, authorityDigest }) => ({
                        _id,
                        revision,
                        bytes,
                        authorityDigest,
                    })),
                    $expr: boundedBody,
                },
                { projection: BODY },
            )
            .limit(selected.length)
            .toArray();
        if (bodies.length !== selected.length) {
            throw new Error("SOURCE_PAGE_CHANGED_OR_CORRUPT");
        }
        const byId = new Map(bodies.map((row) => [row._id, row]));
        const items = await Promise.all(
            selected.map((header: SourceInstallationHeader) => readSourceInstallationDocument(byId.get(header._id)!)),
        );
        return { items, ...(rows.length > selected.length ? { nextCursor: page.cursor(selected.at(-1)!._id) } : {}) };
    }
}

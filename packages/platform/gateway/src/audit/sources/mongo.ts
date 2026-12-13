import type { Db, Collection } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type {
    SourceCommandAuditEvent,
    SourceCommandAuditStore,
} from "cms-gateway/invocation/sources/core/interfaces/ports";
import { fields, snapshot, identifier } from "cms-gateway/protocol/source/fields";
import { sourceCommandAuditEvent, SOURCE_COMMAND_AUDIT_FORMAT } from "./event";

interface SourceCommandAuditDocument {
    readonly _id: string;
    readonly format: typeof SOURCE_COMMAND_AUDIT_FORMAT;
    readonly event: SourceCommandAuditEvent;
}

/** Append-only, tenant-bound native audit; durable failures propagate to the command outcome boundary. */
export class MongoSourceCommandAuditStore implements SourceCommandAuditStore {
    readonly #rows: Collection<SourceCommandAuditDocument>;
    readonly #scope: SourceScope;

    constructor(db: Db, scope: SourceScope) {
        const row = fields(snapshot(scope), ["instanceId", "siteId"]);
        this.#scope = Object.freeze({ instanceId: identifier(row.instanceId), siteId: identifier(row.siteId) });
        this.#rows = db.collection<SourceCommandAuditDocument>("cms_source_command_audit", {
            writeConcern: { w: "majority", j: true },
        });
    }

    async init(): Promise<void> {
        await this.#rows.createIndex({
            "event.instanceId": 1,
            "event.siteId": 1,
            "event.requestId": 1,
            "event.occurredAt": 1,
        });
        await this.#rows.createIndex({ "event.instanceId": 1, "event.siteId": 1, "event.occurredAt": -1 });
    }

    async append(value: SourceCommandAuditEvent): Promise<void> {
        const event = sourceCommandAuditEvent(value, this.#scope);
        await this.#rows.insertOne({
            _id: `${event.instanceId}\0${event.siteId}\0${event.id}`,
            format: SOURCE_COMMAND_AUDIT_FORMAT,
            event,
        });
    }
}

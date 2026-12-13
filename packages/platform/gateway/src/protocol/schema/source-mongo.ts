import type { Db } from "mongodb";
import type { SourceSchemaVersions } from "cms-gateway/invocation/sources/core/interfaces/ports";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope, parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { gatewayActor, expectedTarget } from "cms-gateway/invocation/sources/core/capture/actor";
import { fields, snapshot, identifier, digest, text } from "cms-gateway/protocol/source/fields";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { MongoSchemaVersions } from "./mongo";

/** Native authority boundary around shared immutable v1 seal identities, never a catalogue projection. */
export class MongoSourceSchemaVersions implements SourceSchemaVersions {
    readonly #scope: SourceScope;
    readonly #versions: MongoSchemaVersions;
    constructor(db: Db, scope: SourceScope) {
        const row = fields(snapshot(scope), ["instanceId", "siteId"]);
        this.#scope = Object.freeze({ instanceId: identifier(row.instanceId), siteId: identifier(row.siteId) });
        this.#versions = new MongoSchemaVersions(db);
    }

    async seal(value: Parameters<SourceSchemaVersions["seal"]>[0]): Promise<void> {
        const row = dataFields(value, ["instanceId", "siteId", "actor", "target", "descriptor"]);
        const scope = { instanceId: identifier(row.instanceId), siteId: identifier(row.siteId) };
        assertSourceScope(scope, this.#scope);
        gatewayActor(snapshot(row.actor));
        const target = fields(parseStrictJson(canonicalizeIJson(row.target, 12), 16_384, 12), [
            "authorityId",
            "source",
            "requested",
            "installationId",
            "authorityDigest",
            "runtimeInstanceId",
            "accountId",
            "endpoint",
            "owner",
            "capabilityId",
        ]);
        const { owner, capabilityId, ...pin } = target;
        const checked = expectedTarget(pin)!;
        const declaring = parseSourceReference(owner);
        const resolverId = text(capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z][a-z0-9]*)*$/u);
        const descriptor = dataFields(row.descriptor, ["resourceId", "version", "digest", "schema", "fields"]);
        const resourceId = boundedId(descriptor.resourceId);
        const version = boundedId(descriptor.version);
        const checksum = digest(descriptor.digest);
        // Schema admission/hash checks belong to the resolver boundary. Store only this captured metadata.
        await this.#versions.seal(
            {
                ...scope,
                providerId: checked.authorityId,
                installationId: checked.installationId,
                contractId: declaring.sourceId,
                resolverId,
            },
            { resourceId, version, digest: checksum },
        );
    }
}

function dataFields(value: unknown, required: readonly string[]) {
    const row = fields(value, required);
    if (Object.values(Object.getOwnPropertyDescriptors(row)).some((field) => !("value" in field))) {
        throw new TypeError("Source schema seal requires data fields");
    }
    return row;
}
function boundedId(value: unknown): string {
    if (typeof value !== "string" || value.length < 1 || value.length > 128) {
        throw new TypeError("Invalid Source schema resource/version");
    }
    return value;
}

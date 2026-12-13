import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { assertSourceScope, parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceCommandAuditEvent } from "cms-gateway/invocation/sources/core/interfaces/ports";
import { gatewayActor } from "cms-gateway/invocation/sources/core/capture/actor";
import { fields, identifier, requestId, digest, text } from "cms-gateway/protocol/source/fields";

export const SOURCE_COMMAND_AUDIT_FORMAT = "ulvia-source-command-audit/v1";
const stages = new Set(["started", "rejected", "completed", "declared-error", "outcome-unknown"]);

/** Capture bounded metadata only; payloads, transport credentials and unknown fields refuse before IO. */
export function sourceCommandAuditEvent(value: unknown, scope: SourceScope): SourceCommandAuditEvent {
    const row = fields(
        parseStrictJson(canonicalizeIJson(value, 16), 16_384, 16),
        [
            "id",
            "requestId",
            "occurredAt",
            "instanceId",
            "siteId",
            "source",
            "requested",
            "owner",
            "installationId",
            "capabilityId",
            "actor",
            "stage",
        ],
        ["origin", "rootRequestId", "status", "errorCode"],
    );
    const identity = { instanceId: identifier(row.instanceId), siteId: identifier(row.siteId) };
    assertSourceScope(identity, scope);
    const occurredAt = text(row.occurredAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u);
    if (
        !Number.isFinite(Date.parse(occurredAt)) ||
        new Date(occurredAt).toISOString() !== occurredAt.replace(/Z$/u, occurredAt.includes(".") ? "Z" : ".000Z")
    ) {
        throw new TypeError("Invalid native Source audit timestamp");
    }
    if (
        typeof row.stage !== "string" ||
        !stages.has(row.stage) ||
        (row.status !== undefined &&
            (!Number.isSafeInteger(row.status) || (row.status as number) < 100 || (row.status as number) > 599))
    ) {
        throw new TypeError("Invalid native Source audit outcome");
    }
    const actor = gatewayActor(row.actor);
    let provenance: Pick<SourceCommandAuditEvent, "origin" | "rootRequestId"> = {};
    if (row.origin !== undefined || row.rootRequestId !== undefined) {
        const origin = fields(row.origin, ["source", "installationId", "credentialFingerprint"]);
        const parsed = {
            source: parseSourceReference(origin.source),
            installationId: identifier(origin.installationId),
            credentialFingerprint: digest(origin.credentialFingerprint),
        };
        if (
            actor.kind === "system" ||
            (actor.kind === "source" &&
                canonicalizeIJson(parsed) !==
                    canonicalizeIJson({
                        source: actor.source,
                        installationId: actor.installationId,
                        credentialFingerprint: actor.credentialFingerprint,
                    }))
        ) {
            throw new TypeError("Native Source audit origin disagrees with its actor");
        }
        provenance = { origin: parsed, rootRequestId: requestId(row.rootRequestId) };
    }
    return deepFreeze({
        ...identity,
        id: requestId(row.id),
        requestId: requestId(row.requestId),
        occurredAt,
        source: parseSourceReference(row.source),
        requested: parseSourceReference(row.requested),
        owner: parseSourceReference(row.owner),
        installationId: identifier(row.installationId),
        capabilityId: text(row.capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z][a-z0-9]*)*$/u),
        actor,
        stage: row.stage as SourceCommandAuditEvent["stage"],
        ...provenance,
        ...(row.status === undefined ? {} : { status: row.status as number }),
        ...(row.errorCode === undefined ? {} : { errorCode: text(row.errorCode, /^[A-Z][A-Z0-9_]{0,63}$/u) }),
    });
}

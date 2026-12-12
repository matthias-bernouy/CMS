import { createHash } from "node:crypto";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { assertSourceScope, parseSourceReference, parseSourceSelectionStateHead } from "@bernouy/ulvia-sources/runtime";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { fields, digest, requestId, text, identifier } from "cms-gateway/protocol/source/fields";
import { gatewayActor, expectedTarget } from "cms-gateway/invocation/sources/core/capture/actor";
import type { SourceDelegationRecord, SourceDelegationReference } from "../interfaces/delegation";

export const SOURCE_DELEGATION_LIMITS = Object.freeze({
    recordBytes: 16_384,
    lifetimeMs: 30_000,
    rootDeadlineMs: 15_000,
    activeRoots: 256,
    calls: 32,
    requestBytes: 4 * 1024 * 1024,
});
export function delegationTime(value: number) {
    if (!Number.isSafeInteger(value) || value < 0 || value > 8_640_000_000_000_000) {
        throw new TypeError("Invalid native Source delegation clock");
    }
    return value;
}
export function sourceDelegationHash(value: string) {
    text(value, /^[A-Za-z0-9_-]{43}$/u);
    if (Buffer.from(value, "base64url").toString("base64url") !== value) {
        throw new TypeError("Noncanonical native Source delegation ticket");
    }
    return `sha256:${createHash("sha256").update(`ulvia-source-delegation-ticket/v1\0${value}`).digest("hex")}`;
}
export function sourceDelegationReference(scope: SourceScope, value: unknown): SourceDelegationReference {
    const row = fields(parseStrictJson(canonicalizeIJson(value), 1024, 4), ["instanceId", "siteId", "hash"]);
    const reference = {
        instanceId: identifier(row.instanceId),
        siteId: identifier(row.siteId),
        hash: digest(row.hash),
    };
    assertSourceScope(reference, scope);
    return Object.freeze(reference);
}
export function parseSourceDelegationRecord(scope: SourceScope, value: unknown): SourceDelegationRecord {
    const row = fields(parseStrictJson(canonicalizeIJson(value, 16), SOURCE_DELEGATION_LIMITS.recordBytes, 16), [
        "format",
        "instanceId",
        "siteId",
        "hash",
        "requestId",
        "target",
        "owner",
        "capabilityId",
        "selectionState",
        "actor",
        "credentialFingerprint",
        "createdAt",
        "expiresAt",
    ]);
    if (row.format !== "ulvia-source-delegation/v1") {
        throw new TypeError("Invalid native Source delegation format");
    }
    const reference = sourceDelegationReference(scope, {
        instanceId: row.instanceId,
        siteId: row.siteId,
        hash: row.hash,
    });
    const createdAt = delegationTime(row.createdAt as number);
    const expiresAt = delegationTime(row.expiresAt as number);
    const actor = gatewayActor(row.actor);
    if (
        (actor.kind !== "anonymous" && actor.kind !== "user" && actor.kind !== "administrator") ||
        (actor.kind !== "anonymous" && actor.authorizationRevision === undefined) ||
        expiresAt <= createdAt ||
        expiresAt - createdAt > SOURCE_DELEGATION_LIMITS.lifetimeMs
    ) {
        throw new TypeError("Native Source delegation needs a current browser actor revision and bounded lease");
    }
    return deepFreeze({
        ...reference,
        format: "ulvia-source-delegation/v1",
        requestId: requestId(row.requestId),
        target: expectedTarget(row.target)!,
        owner: parseSourceReference(row.owner),
        capabilityId: text(row.capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z][a-z0-9]*)*$/u),
        selectionState: parseSourceSelectionStateHead(scope, row.selectionState),
        actor,
        credentialFingerprint: digest(row.credentialFingerprint),
        createdAt,
        expiresAt,
    });
}

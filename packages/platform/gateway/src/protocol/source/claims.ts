import { isTraceContext } from "@bernouy/logging";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type {
    SourceInvocationClaims,
    SourceInvocationActor,
    SourceInvocationOrigin,
    SourceDelegatedInvocationOrigin,
} from "./interfaces";
import { SOURCE_INVOCATION_PROTOCOL, snapshot, fields, identifier, requestId, digest, text, seconds } from "./fields";

function origin(value: unknown): SourceInvocationOrigin {
    const row = fields(value, ["source", "installationId", "credentialFingerprint"]);
    return {
        source: parseSourceReference(row.source),
        installationId: identifier(row.installationId),
        credentialFingerprint: digest(row.credentialFingerprint),
    };
}
function delegatedOrigin(value: unknown): SourceDelegatedInvocationOrigin {
    const row = fields(value, ["source", "installationId", "credentialFingerprint", "requested", "capabilityId"]);
    return {
        ...origin({
            source: row.source,
            installationId: row.installationId,
            credentialFingerprint: row.credentialFingerprint,
        }),
        requested: parseSourceReference(row.requested),
        capabilityId: text(row.capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u),
    };
}
export function parseSourceDelegatedInvocationOrigin(value: unknown): SourceDelegatedInvocationOrigin {
    return deepFreeze(delegatedOrigin(snapshot(value)));
}
function actor(value: unknown): SourceInvocationActor {
    const kind = fields(
        value,
        ["kind"],
        ["subjectId", "serviceId", "source", "installationId", "credentialFingerprint"],
    ).kind;
    switch (kind) {
        case "anonymous":
            fields(value, ["kind"]);
            return { kind };
        case "user":
        case "administrator": {
            const row = fields(value, ["kind", "subjectId"]);
            return { kind, subjectId: text(row.subjectId, /^[\x20-\x7e]{1,256}$/u) };
        }
        case "system": {
            const row = fields(value, ["kind", "serviceId"]);
            return { kind, serviceId: identifier(row.serviceId) };
        }
        case "source": {
            const { kind: _, ...row } = fields(value, ["kind", "source", "installationId", "credentialFingerprint"]);
            return { kind, ...origin(row) };
        }
        default:
            throw new TypeError("Invalid Source invocation actor");
    }
}

/** Parse a bounded actor envelope; authentication and current host grants remain separate. */
export function parseSourceInvocationActor(value: unknown): SourceInvocationActor {
    return deepFreeze(actor(snapshot(value)));
}

export function parseSourceInvocationClaims(value: unknown): SourceInvocationClaims {
    const row = fields(
        snapshot(value),
        [
            "protocol",
            "requestId",
            "instanceId",
            "siteId",
            "runtimeInstanceId",
            "accountId",
            "installationId",
            "authorityDigest",
            "source",
            "requested",
            "capabilityId",
            "binding",
            "actor",
            "issuedAt",
            "expiresAt",
        ],
        ["trace", "eventCausation", "connectionId", "origin", "rootRequestId", "delegation"],
    );
    const issuedAt = seconds(row.issuedAt);
    const expiresAt = seconds(row.expiresAt);
    if (row.protocol !== SOURCE_INVOCATION_PROTOCOL || expiresAt <= issuedAt || expiresAt - issuedAt > 30) {
        throw new TypeError("Invalid Source invocation protocol or lease");
    }
    const claimedActor = actor(row.actor);
    const binding = fields(row.binding, ["id", "transport"]);
    if (binding.transport !== "http") {
        throw new TypeError("Source invocation requires an executable HTTP binding");
    }
    const trace = row.trace;
    if (trace !== undefined && (!isTraceContext(trace) || trace.spanId !== row.requestId)) {
        throw new TypeError("Invalid Source invocation trace");
    }
    const eventCausation = row.eventCausation;
    if (
        eventCausation !== undefined &&
        (!Array.isArray(eventCausation) ||
            eventCausation.length > 32 ||
            eventCausation.some((hash) => typeof hash !== "string" || !/^[a-f0-9]{64}$/u.test(hash)))
    ) {
        throw new TypeError("Invalid Source invocation event ancestry");
    }
    let provenance: SourceDelegatedInvocationOrigin | undefined;
    if (row.origin !== undefined || row.rootRequestId !== undefined) {
        if (
            row.origin === undefined ||
            row.rootRequestId === undefined ||
            ["source", "system"].includes(claimedActor.kind) ||
            row.delegation !== undefined
        ) {
            throw new TypeError("Invalid delegated Source invocation provenance");
        }
        provenance = delegatedOrigin(row.origin);
    }
    let delegation: SourceInvocationClaims["delegation"];
    if (row.delegation !== undefined) {
        const lease = fields(row.delegation, ["ticket", "expiresAt"]);
        if (
            !["anonymous", "user", "administrator"].includes(claimedActor.kind) ||
            !Number.isSafeInteger(lease.expiresAt) ||
            (lease.expiresAt as number) <= issuedAt * 1000 ||
            (lease.expiresAt as number) > expiresAt * 1000
        ) {
            throw new TypeError("Invalid Source invocation delegation lease");
        }
        delegation = { ticket: text(lease.ticket, /^[A-Za-z0-9_-]{43}$/u), expiresAt: lease.expiresAt as number };
    }
    return deepFreeze({
        protocol: SOURCE_INVOCATION_PROTOCOL,
        requestId: requestId(row.requestId),
        instanceId: identifier(row.instanceId),
        siteId: identifier(row.siteId),
        runtimeInstanceId: identifier(row.runtimeInstanceId),
        accountId: identifier(row.accountId),
        installationId: identifier(row.installationId),
        authorityDigest: digest(row.authorityDigest),
        source: parseSourceReference(row.source),
        requested: parseSourceReference(row.requested),
        capabilityId: text(row.capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u),
        binding: { id: identifier(binding.id), transport: "http" },
        actor: claimedActor,
        issuedAt,
        expiresAt,
        ...(trace ? { trace } : {}),
        ...(eventCausation ? { eventCausation: eventCausation as readonly string[] } : {}),
        ...(row.connectionId !== undefined ? { connectionId: identifier(row.connectionId) } : {}),
        ...(provenance ? { origin: provenance, rootRequestId: requestId(row.rootRequestId) } : {}),
        ...(delegation ? { delegation } : {}),
    });
}

/** Recheck a verified lease after asynchronous setup; this does not authenticate unverified claims. */
export function sourceInvocationIsCurrent(claims: SourceInvocationClaims, nowSeconds: number): boolean {
    return (
        Number.isSafeInteger(nowSeconds) &&
        nowSeconds >= 0 &&
        claims.issuedAt <= nowSeconds + 5 &&
        claims.expiresAt >= nowSeconds - 5
    );
}

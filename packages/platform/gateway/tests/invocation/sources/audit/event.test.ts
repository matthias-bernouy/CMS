import { expect, test } from "bun:test";
import { sourceCommandAuditEvent } from "cms-gateway/audit/sources/event";
import { auditEvent, auditScope } from "./fixture";

test("native audit captures exact concrete, requested and declaring Source pins without retaining mutable caller data", () => {
    const event = auditEvent();
    const captured = sourceCommandAuditEvent(event, auditScope);
    expect(captured).toEqual(event);
    expect(captured.source.sourceId).not.toBe(captured.requested.sourceId);
    expect(captured.owner.sourceId).not.toBe(captured.source.sourceId);
    Object.assign(event.source, { version: "2.0.0" });
    Object.assign(event.actor, { subjectId: "changed" });
    expect(captured.source.version).toBe("1.0.0");
    expect(captured.actor).toHaveProperty("subjectId", "cms-user");
    expect(Object.isFrozen(captured.actor)).toBe(true);
    expect(Object.isFrozen(captured.source)).toBe(true);
});

test("native audit refuses foreign scopes, unknown payloads, malformed metadata and provenance before persistence", () => {
    const event = auditEvent();
    for (const patch of [
        { instanceId: "foreign-cms" },
        { siteId: "foreign-site" },
        { source: { ...event.source, digest: "unverified" } },
        { input: { token: "never-persist-business-input" } },
        { output: true },
        { token: "never-persist-transport-token" },
        { actor: { ...event.actor, token: "private" } },
        { actor: { kind: "anonymous", authorizationRevision: 1 } },
        { id: "unknown" },
        { requestId: "unknown" },
        { occurredAt: "2026-02-31T10:00:00.000Z" },
        { occurredAt: "yesterday" },
        { status: 99 },
        { status: 600 },
        { status: 200.5 },
        { stage: "success" },
        { capabilityId: "notes.unknown-cap-0" },
        { errorCode: "private exception text" },
        { rootRequestId: crypto.randomUUID() },
        { origin: {} },
        { description: "x".repeat(16_384) },
    ]) {
        expect(() => sourceCommandAuditEvent({ ...event, ...patch }, auditScope)).toThrow();
    }
    let evaluated = false;
    expect(() =>
        sourceCommandAuditEvent(
            {
                ...event,
                get unknown() {
                    evaluated = true;
                    return "private";
                },
            },
            auditScope,
        ),
    ).toThrow();
    expect(evaluated).toBe(false);
});

test("native delegated audit retains the authenticated Source origin and rejects mismatched or incomplete provenance", () => {
    const event = auditEvent();
    const origin = {
        source: event.source,
        installationId: event.installationId,
        credentialFingerprint: `sha256:${"b".repeat(64)}`,
        requested: event.requested,
        capabilityId: "notes.available",
    };
    const delegated = {
        ...event,
        actor: {
            kind: "source" as const,
            source: origin.source,
            installationId: origin.installationId,
            credentialFingerprint: origin.credentialFingerprint,
        },
        origin,
        rootRequestId: crypto.randomUUID(),
    };
    expect(sourceCommandAuditEvent(delegated, auditScope)).toEqual(delegated);
    for (const patch of [
        { actor: { kind: "system", serviceId: "worker" } },
        { origin: { ...origin, installationId: "another-installation" } },
        { origin: { ...origin, credentialFingerprint: `sha256:${"c".repeat(64)}` } },
        { origin: { ...origin, source: { ...origin.source, version: "2.0.0" } } },
        { origin: { ...origin, token: "private" } },
    ]) {
        expect(() => sourceCommandAuditEvent({ ...delegated, ...patch }, auditScope)).toThrow();
    }
    expect(
        sourceCommandAuditEvent(
            { ...event, stage: "declared-error", errorCode: "REVISION_CONFLICT", status: 409 },
            auditScope,
        ),
    ).toMatchObject({
        errorCode: "REVISION_CONFLICT",
        status: 409,
    });
});

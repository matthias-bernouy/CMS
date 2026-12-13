import type { SourceCommandAuditEvent } from "@bernouy/cms-gateway/source";

export const auditScope = { instanceId: "cms:audit", siteId: "default" };
export function auditEvent(): SourceCommandAuditEvent {
    const pin = { sourceId: "example/notes", version: "1.0.0", digest: `sha256:${"a".repeat(64)}` };
    return {
        ...auditScope,
        id: crypto.randomUUID(),
        requestId: crypto.randomUUID(),
        occurredAt: "2026-12-13T10:00:00.000Z",
        source: pin,
        requested: { ...pin, sourceId: "example/notes-api" },
        owner: { ...pin, sourceId: "example/base" },
        installationId: "source-installation",
        capabilityId: "notes.write",
        actor: { kind: "administrator", subjectId: "cms-user", authorizationRevision: 3 },
        stage: "started",
    };
}

import { sourceTarget } from "cms-gateway/invocation/sources/core/authorization";
import { sourceDelegationHash } from "cms-gateway/access/sources/core/records";
import type { SourceDelegationRecord } from "cms-gateway/access/sources/interfaces/delegation";
import { routingFixture } from "../../invocation/sources/fixture";

export const NOW = Date.parse("2026-12-12T00:00:01Z");
export function ticket(index = 1) {
    const bytes = Buffer.alloc(32);
    bytes.writeUInt32BE(index);
    return bytes.toString("base64url");
}
export async function delegationFixture(override: Record<string, unknown> = {}) {
    const f = await routingFixture();
    await f.add("example/notes", override);
    await f.review();
    const route = (await f.resolver.resolve(f.scope, "example/notes"))!;
    const record: SourceDelegationRecord = {
        format: "ulvia-source-delegation/v1",
        ...f.scope,
        hash: sourceDelegationHash(ticket()),
        requestId: crypto.randomUUID(),
        target: sourceTarget(route),
        owner: route.capabilities[0]!.owner,
        capabilityId: "notes.available",
        selectionState: route.selectionState,
        actor: { kind: "administrator", subjectId: "global-user", authorizationRevision: 3 },
        credentialFingerprint: `sha256:${"a".repeat(64)}`,
        createdAt: NOW,
        expiresAt: NOW + 15_000,
    };
    const reference = { ...f.scope, hash: record.hash };
    return { ...f, route, record, reference };
}

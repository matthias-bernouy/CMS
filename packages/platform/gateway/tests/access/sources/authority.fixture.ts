import { SourceDelegationAuthority } from "cms-gateway/access/sources/core/authority";
import { InMemorySourceDelegationStore } from "cms-gateway/access/sources/default-implementation/memory";
import type {
    SourceDelegationAuthorityOptions,
    SourceDelegationIssue,
    SourceDelegationCall,
} from "cms-gateway/access/sources/interfaces/authority";
import type { SourceDelegationActor } from "cms-gateway/access/sources/interfaces/delegation";
import { delegationFixture, NOW } from "./fixture";

export async function authorityFixture(
    override: Record<string, unknown> = {},
    targetOverride: Record<string, unknown> = {},
) {
    const f = await delegationFixture({
        delegation: {
            sources: ["*"],
            allow: [{ sourceId: "example/target", capabilityId: "notes.available", effect: "query" }],
        },
        ...override,
    });
    await f.add("example/target", targetOverride);
    await f.review();
    const root = (await f.resolver.resolve(f.scope, "example/notes"))!;
    const target = (await f.resolver.resolve(f.scope, "example/target"))!;
    const store = new InMemorySourceDelegationStore(f.scope);
    const state: {
        actor: SourceDelegationActor | null;
        credential: string | null;
        allow: boolean;
        now: number;
        afterGrant?: () => Promise<void>;
    } = { actor: f.record.actor, credential: f.record.credentialFingerprint, allow: true, now: NOW };
    const counts = { create: 0, get: 0, consume: 0, close: 0 };
    const options: SourceDelegationAuthorityOptions = {
        scope: f.scope,
        routes: f.resolver,
        store: {
            create: async (record, now) => {
                counts.create++;
                return store.create(record, now);
            },
            get: async (ref, now) => {
                counts.get++;
                return store.get(ref, now);
            },
            consume: async (ref, now, bytes) => {
                counts.consume++;
                return store.consume(ref, now, bytes);
            },
            close: async (ref, id) => {
                counts.close++;
                return store.close(ref, id);
            },
        },
        inspectActor: async () => state.actor,
        credentialFingerprint: async () => state.credential,
        authorize: async () => {
            await state.afterGrant?.();
            return state.allow;
        },
        now: () => state.now,
    };
    const issue: SourceDelegationIssue = {
        route: root,
        actor: f.record.actor,
        requestId: crypto.randomUUID(),
        capabilityId: "notes.available",
        deadline: NOW + 15_000,
    };
    const call = (ticket: string): SourceDelegationCall => ({
        ...f.scope,
        ticket,
        origin: {
            source: root.installation.installation.approval.source,
            installationId: root.selection.installationId,
            credentialFingerprint: f.record.credentialFingerprint,
        },
        sourceId: target.requested.sourceId,
        capabilityId: "notes.available",
    });
    return {
        ...f,
        root,
        target,
        store,
        state,
        counts,
        options,
        issue,
        call,
        authority: new SourceDelegationAuthority(options),
    };
}

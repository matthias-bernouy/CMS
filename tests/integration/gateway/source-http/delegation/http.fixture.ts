import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceDelegationStore } from "@bernouy/cms-gateway/source/delegation";
import { expect } from "bun:test";
import { SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import { SourceDelegationAuthority, sourceDelegationHash } from "@bernouy/cms-gateway/source/delegation";
import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import { NodeSourceHttpNetwork } from "@bernouy/cms-gateway/source/node";
import { signSourceInvocationToken, verifySourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { nativeDelegationState } from "./state";
import { delegatedSourceBuild } from "./definitions";

export async function delegatedHttpJourney(makeLedger: (scope: SourceScope) => Promise<SourceDelegationStore>) {
    const receivers = [
        async (_request: Request): Promise<Response> => new Response(null, { status: 503 }),
        async (_request: Request): Promise<Response> => new Response(null, { status: 503 }),
    ];
    const servers = receivers.map((_receive, index) =>
        Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => receivers[index]!(request) }),
    );
    try {
        const names = ["delegator", "target"] as const;
        const builds = await Promise.all(
            names.map((name, index) => delegatedSourceBuild(name, `http://127.0.0.1:${servers[index]!.port}`)),
        );
        const f = await nativeDelegationState(
            builds.map((build, index) => ({
                source: build.source,
                name: names[index]!,
                origin: `http://127.0.0.1:${servers[index]!.port}`,
            })),
        );
        const actor = {
            kind: "administrator" as const,
            subjectId: "cms-global-user-never-forwarded",
            authorizationRevision: 3,
        };
        const forward = new Map(names.map((name) => [name, `${name}-forward-${"a".repeat(48)}`]));
        const reverse = new Map(names.map((name) => [name, `sha256:${(name === "delegator" ? "b" : "c").repeat(64)}`]));
        const ledger = await makeLedger(f.scope);
        const delegations = new SourceDelegationAuthority({
            scope: f.scope,
            routes: f.resolver,
            store: ledger,
            inspectActor: async () => actor,
            authorize: async () => true,
            credentialFingerprint: async (route) =>
                reverse.get(route.source.release.sourceId.split("/")[1] as "delegator" | "target")!,
            now: () => f.nowMs,
        });
        const received: SourceInvocationClaims[] = [];
        let effects = 0;
        const gateway = new SourceCapabilityGateway({
            scope: f.scope,
            routes: f.resolver,
            delegations,
            authorize: async () => true,
            identities: {
                getOrCreate: async ({ authorityId }, subjectId) => {
                    expect(subjectId).toBe(actor.subjectId);
                    return authorityId.endsWith("delegator-authority") ? "delegator-user-alias" : "target-user-alias";
                },
            },
            now: () => f.now,
            transport: new SourceHttpTransport({
                nowSeconds: () => f.nowMs / 1000,
                network: new NodeSourceHttpNetwork({
                    nowSeconds: () => f.nowMs / 1000,
                    authorize: async (request) => {
                        const name = request.claims.source.sourceId.split("/")[1] as "delegator" | "target";
                        expect(request.credentialRef).toBe(
                            name === "delegator" ? "${DELEGATOR_FORWARD}" : "${TARGET_FORWARD}",
                        );
                        return { token: signSourceInvocationToken(forward.get(name)!, request.claims) };
                    },
                }),
            }),
        });
        for (const [index, build] of builds.entries()) {
            const name = names[index]!;
            const installation = f.approved.find(
                ({ installation }) => installation.approval.source.sourceId === build.source.release.sourceId,
            )!.installation;
            receivers[index] = (
                await createSource(
                    build,
                    {
                        read: async (claims) => {
                            received.push(claims);
                            expect(JSON.stringify(claims)).not.toContain(actor.subjectId);
                            if (name === "target") {
                                effects++;
                                expect(claims.delegation).toBeUndefined();
                                return true;
                            }
                            const result = await gateway.invoke({
                                ...f.scope,
                                sourceId: "example/target",
                                capabilityId: "read",
                                input: {},
                                actor: {
                                    kind: "source",
                                    source: claims.source,
                                    installationId: claims.installationId,
                                    credentialFingerprint: reverse.get("delegator")!,
                                },
                                delegationTicket: claims.delegation!.ticket,
                            });
                            return result.kind === "success" && result.output === true;
                        },
                    },
                    {
                        scope: {
                            ...f.scope,
                            authorityId: installation.authorityId,
                            accountId: installation.accountId,
                            runtimeInstanceId: installation.runtimeInstanceId,
                        },
                        installations: f.installations,
                        nowSeconds: () => f.nowMs / 1000,
                        authenticate: async (request) =>
                            verifySourceInvocationToken(
                                request.headers.get("authorization")!.slice(7),
                                forward.get(name)!,
                                f.nowMs / 1000,
                            ),
                        authorize: async ({ claims }) => claims.actor.kind === "administrator",
                    },
                )
            ).fetch;
        }
        expect(
            await gateway.invoke({ ...f.scope, sourceId: "example/delegator", capabilityId: "read", input: {}, actor }),
        ).toMatchObject({ kind: "success", output: true });
        expect(effects).toBe(1);
        expect(received[0]!.actor).toEqual({ kind: "administrator", subjectId: "delegator-user-alias" });
        expect(received[1]!.actor).toEqual({ kind: "administrator", subjectId: "target-user-alias" });
        expect(received[1]!.origin!.source).toEqual(received[0]!.source);
        expect(received[1]!.rootRequestId).toBe(received[0]!.requestId);
        expect(received[1]!.expiresAt * 1000).toBeLessThanOrEqual(received[0]!.delegation!.expiresAt);
        expect(
            await ledger.get({ ...f.scope, hash: sourceDelegationHash(received[0]!.delegation!.ticket) }, f.nowMs),
        ).toBeNull();
    } finally {
        await Promise.all(servers.map((server) => server.stop(true)));
    }
}

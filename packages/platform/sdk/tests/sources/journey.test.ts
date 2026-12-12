import { expect, test } from "bun:test";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { signProviderInvocationToken, verifyProviderInvocationToken } from "@bernouy/cms-gateway/protocol";
import type { ProviderInvocationClaims } from "@bernouy/cms-gateway/protocol";
import { CapabilityGateway } from "@bernouy/cms-gateway";
import { HttpGatewayTransport } from "@bernouy/cms-gateway/http";
import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import { sourceRouteBuild } from "./runtimeRoute";
import { observedRoute } from "../provider/support/route";
import { compileNotes } from "./support";

const secret = `source-only-test-${"a".repeat(64)}`;

test("a source serves signed Gateway calls and refuses foreign instance, capability, authorization and invalid writes", async () => {
    let receive: (request: Request) => Promise<Response> = async () => new Response(null, { status: 503 });
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => receive(request) });
    try {
        const origin = `http://127.0.0.1:${server.port}`;
        const build = await compileNotes(origin);
        let text = "before";
        let writes = 0;
        let allow = true;
        receive = createSource(
            build,
            {
                notes: {
                    read: () => text,
                    write: (value) => {
                        text = value;
                        writes++;
                    },
                },
            },
            {
                scope: { siteId: "site-source", instanceId: "instance:source" },
                authenticate: async (request) => ({
                    siteId: "site-source",
                    providerId: build.source.release.sourceId,
                    claims: verifyProviderInvocationToken(request.headers.get("authorization")!.slice(7), secret),
                }),
                authorize: async () => allow,
            },
        ).fetch;
        const route = observedRoute(
            await sourceRouteBuild(build),
            origin,
            "site-source",
            "instance:source",
            "example/notes",
        );
        const gateway = new CapabilityGateway({
            routes: { resolve: async () => route, isCurrent: async () => true },
            authorize: async () => true,
            transport: new HttpGatewayTransport({
                network: new NodeGatewayHttpNetwork({ resolveToken: async () => secret }),
            }),
        });
        const result = await gateway.invoke({
            siteId: "site-source",
            contractId: "example/notes",
            capabilityId: "notes.read",
            input: {},
            actor: { kind: "anonymous" },
        });
        expect(result).toMatchObject({ kind: "success", output: { text: "before" } });
        async function write(input: unknown, patch: Partial<ProviderInvocationClaims> = {}) {
            const now = Math.floor(Date.now() / 1000);
            const claims: ProviderInvocationClaims = {
                version: 1,
                requestId: crypto.randomUUID(),
                instanceId: "instance:source",
                contractId: "example/notes",
                contractVersion: "1.0.0",
                capabilityId: "notes.write",
                issuedAt: now,
                expiresAt: now + 20,
                ...patch,
            };
            return fetch(`${origin}/notes`, {
                method: "POST",
                headers: {
                    authorization: `Bearer ${signProviderInvocationToken(secret, claims)}`,
                    "x-ulvia-request-id": claims.requestId,
                    "content-type": "application/json",
                },
                body: JSON.stringify(input),
            });
        }
        expect((await write({ text: "after" })).status).toBe(200);
        expect(text).toBe("after");
        expect(writes).toBe(1);
        for (const patch of [
            { instanceId: "instance:other" },
            { contractId: "other/notes" },
            { capabilityId: "notes.read" },
        ]) {
            expect((await write({ text: "bad" }, patch)).ok).toBe(false);
            expect(writes).toBe(1);
        }
        expect((await write({ text: "a".repeat(33) })).ok).toBe(false);
        expect(writes).toBe(1);
        allow = false;
        expect((await write({ text: "denied" })).ok).toBe(false);
        expect(writes).toBe(1);
    } finally {
        await server.stop(true);
    }
});

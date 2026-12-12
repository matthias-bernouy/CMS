import { expect, test } from "bun:test";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { sourceRuntimeFixture } from "./fixture";
import { sourceAuthorization } from "./network";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { CapabilityGateway } from "@bernouy/cms-gateway";
import { HttpGatewayTransport } from "@bernouy/cms-gateway/http";
import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import { sourceRouteBuild } from "./route";
import { observedRoute } from "../../provider/support/route";
import { compileNotes } from "../support";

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
        const fixture = await sourceRuntimeFixture(build, secret);
        receive = (
            await createSource(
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
                    ...fixture.options,
                    authorize: async () => allow,
                },
            )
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
                network: new NodeGatewayHttpNetwork({
                    authorize: sourceAuthorization(fixture, secret, { kind: "anonymous" }),
                }),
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
        async function write(input: unknown, patch: Partial<SourceInvocationClaims> = {}) {
            const claims = fixture.claims("notes.write", {
                actor: { kind: "administrator", subjectId: "admin-alias" },
                ...patch,
            });
            return fetch(`${origin}/notes`, {
                method: "POST",
                headers: {
                    authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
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
            { source: { ...fixture.pin, sourceId: "other/notes" } },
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

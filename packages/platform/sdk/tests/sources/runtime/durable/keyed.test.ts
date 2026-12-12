import { expect, test } from "bun:test";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { notesSource } from "../../support";
import { sourceRuntimeFixture } from "../fixture";

test("native keyed execution retains host authority, separates CMS tenants and rejects denied replays before lookup", async () => {
    const base = notesSource();
    const source = defineSource({
        ...base,
        capabilities: [
            base.capabilities[0],
            {
                ...base.capabilities[1],
                behavior: { ...base.capabilities[1].behavior, idempotency: "keyed" },
            },
        ],
    });
    const build = await compileSource(implementSource(source));
    const secret = "native-keyed-source-test-key-with-adequate-length";
    let writes = 0;
    let lookups = 0;
    let allowed = true;
    const receipts = new Map<string, unknown>(); // Explicit test double for the required durable host port.
    const mount = async (instanceId: string) => {
        const f = await sourceRuntimeFixture(build, secret, { instanceId, siteId: "shared-site" });
        const runtime = await createSource(
            build,
            {
                notes: {
                    read: () => "",
                    write: () => {
                        writes++;
                    },
                },
            },
            {
                ...f.options,
                authorize: async () => allowed,
                executeKeyed: async (invocation, execute) => {
                    lookups++;
                    expect(invocation.providerId).toBe("example/retained-authority");
                    expect(invocation.instanceId).toBe(instanceId);
                    expect(invocation.context.providerId).toBe(invocation.providerId);
                    expect(invocation.context.invocation?.instanceId).toBe(instanceId);
                    expect(invocation.context.sourceInvocation?.instanceId).toBe(instanceId);
                    expect(invocation.context.sourceInvocation?.runtimeInstanceId).toBe("runtime:source");
                    expect(invocation.context.sourceInvocation?.source).toEqual(f.pin);
                    expect(invocation.context.actorKind).toBeUndefined();
                    expect(invocation.context.sourceInvocation?.actor).toEqual({
                        kind: "administrator",
                        subjectId: "stable-actor-alias",
                    });
                    const key = [
                        invocation.providerId,
                        invocation.instanceId,
                        invocation.siteId,
                        invocation.contractId,
                        invocation.version,
                        invocation.capabilityId,
                        invocation.key,
                    ].join("\0");
                    if (receipts.has(key)) {
                        return receipts.get(key);
                    }
                    const result = await execute();
                    receipts.set(key, result);
                    return result;
                },
            },
        );
        return () => {
            const claims = f.claims("notes.write", {
                actor: { kind: "administrator", subjectId: "stable-actor-alias" },
            });
            return runtime.fetch(
                new Request("https://notes.example.com/notes", {
                    method: "POST",
                    body: '{"text":"once"}',
                    headers: {
                        authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
                        "x-ulvia-request-id": claims.requestId,
                        "idempotency-key": "retained-key",
                        "content-type": "application/json",
                    },
                }),
            );
        };
    };
    const first = await mount("cms-one");
    expect((await first()).status).toBe(200);
    expect((await first()).status).toBe(200);
    expect({ writes, lookups }).toEqual({ writes: 1, lookups: 2 });
    allowed = false;
    expect((await first()).status).toBe(403);
    expect({ writes, lookups }).toEqual({ writes: 1, lookups: 2 });
    allowed = true;
    const second = await mount("cms-two");
    expect((await second()).status).toBe(200);
    expect({ writes, lookups }).toEqual({ writes: 2, lookups: 3 });
    expect(receipts.size).toBe(2);
});

test("expiry or revocation during a default guard refuses before a keyed receipt lookup", async () => {
    const secret = "native-source-delayed-guard-test-key-with-adequate-length";
    for (const change of ["expire", "revoke"] as const) {
        const base = notesSource();
        let guard: () => Promise<void> = async () => {};
        let lookups = 0;
        let writes = 0;
        const source = defineSource({
            ...base,
            capabilities: [
                base.capabilities[0],
                {
                    ...base.capabilities[1],
                    behavior: { ...base.capabilities[1].behavior, idempotency: "keyed" },
                    authorize: () => guard(),
                },
            ],
        });
        const build = await compileSource(implementSource(source));
        const f = await sourceRuntimeFixture(build, secret);
        const claims = f.claims("notes.write", { actor: { kind: "administrator", subjectId: "stable-actor" } });
        guard = async () => {
            if (change === "expire") {
                f.setClock(claims.expiresAt + 6);
            } else {
                await f.set({ ...f.current().installation, status: "revoked" });
            }
        };
        const runtime = await createSource(
            build,
            {
                notes: {
                    read: () => "",
                    write: () => {
                        writes++;
                    },
                },
            },
            {
                ...f.options,
                executeKeyed: async (_invocation, execute) => {
                    lookups++;
                    return execute();
                },
            },
        );
        const response = await runtime.fetch(
            new Request("https://notes.example.com/notes", {
                method: "POST",
                body: '{"text":"denied"}',
                headers: {
                    authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
                    "x-ulvia-request-id": claims.requestId,
                    "idempotency-key": "pending-guard",
                    "content-type": "application/json",
                },
            }),
        );
        expect(response.status).toBe(403);
        expect({ writes, lookups }).toEqual({ writes: 0, lookups: 0 });
    }
});

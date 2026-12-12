import { expect, test } from "bun:test";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { signProviderInvocationToken } from "@bernouy/cms-gateway/protocol";
import { compileNotes } from "../support";
import { sourceRuntimeFixture } from "./fixture";

const secret = "native-source-boundary-test-key-with-adequate-length";

test("native receiver refuses foreign scopes, bindings and predecessor tokens before storage or business writes", async () => {
    const build = await compileNotes();
    const f = await sourceRuntimeFixture(build, secret);
    let writes = 0;
    const runtime = await createSource(
        build,
        {
            notes: {
                read: () => "notes",
                write: () => {
                    writes++;
                },
            },
        },
        f.options,
    );
    const call = (patch: Partial<SourceInvocationClaims> = {}, token?: string) => {
        const claims = f.claims("notes.write", {
            actor: { kind: "administrator", subjectId: "stable-alias" },
            ...patch,
        });
        return runtime.fetch(
            new Request("https://notes.example.com/notes", {
                method: "POST",
                headers: {
                    authorization: `Bearer ${token ?? signSourceInvocationToken(secret, claims)}`,
                    "x-ulvia-request-id": claims.requestId,
                    "content-type": "application/json",
                },
                body: JSON.stringify({ text: "after" }),
            }),
        );
    };
    for (const patch of [
        { instanceId: "foreign-cms" },
        { siteId: "foreign-site" },
        { runtimeInstanceId: "foreign-runtime" },
        { accountId: "foreign-account" },
        { source: { ...f.pin, sourceId: "example/foreign" } },
        { requested: { ...f.pin, digest: `sha256:${"b".repeat(64)}` } },
        { binding: { id: "unknown", transport: "http" as const } },
        { capabilityId: "notes.read" },
        { actor: { kind: "anonymous" as const } },
    ]) {
        expect((await call(patch)).status).toBe(401);
    }
    const now = Math.floor(Date.now() / 1000);
    const old = signProviderInvocationToken(secret, {
        version: 1,
        requestId: crypto.randomUUID(),
        instanceId: f.options.scope.instanceId,
        contractId: f.pin.sourceId,
        contractVersion: f.pin.version,
        capabilityId: "notes.write",
        issuedAt: now,
        expiresAt: now + 20,
    });
    expect((await call({}, old)).status).toBe(401);
    expect(f.reads).toEqual({ full: 0, metadata: 0 });
    expect(writes).toBe(0);
    expect((await call()).status).toBe(200);
    expect(writes).toBe(1);
    expect(f.reads).toEqual({ full: 1, metadata: 2 });
});

test("authority changes and lease expiry during host authorization refuse before execution", async () => {
    const build = await compileNotes();
    for (const change of ["revoke", "credential", "expire"] as const) {
        const f = await sourceRuntimeFixture(build, secret);
        let writes = 0;
        const claims = f.claims("notes.write", { actor: { kind: "administrator", subjectId: "stable-alias" } });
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
                authorize: async () => {
                    if (change === "expire") {
                        f.setClock(claims.expiresAt + 6);
                    } else {
                        await f.set({
                            ...f.current().installation,
                            ...(change === "revoke" ? { status: "revoked" } : { credentialRef: "${ROTATED_FORWARD}" }),
                        });
                    }
                    return true;
                },
            },
        );
        const response = await runtime.fetch(
            new Request("https://notes.example.com/notes", {
                method: "POST",
                headers: {
                    authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
                    "x-ulvia-request-id": claims.requestId,
                    "content-type": "application/json",
                },
                body: JSON.stringify({ text: "denied" }),
            }),
        );
        expect(response.status).toBe(403);
        expect(writes).toBe(0);
    }
});

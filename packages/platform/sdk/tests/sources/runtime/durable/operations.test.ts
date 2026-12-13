import { expect, test } from "bun:test";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { notesSource } from "../../support";
import { sourceRuntimeFixture } from "../fixture";

test("native operation enqueue preserves provenance and rechecks authority after a default guard", async () => {
    const secret = "native-source-operation-test-key-with-adequate-length";
    for (const change of ["none", "expire", "revoke"] as const) {
        const base = notesSource();
        let guard: () => Promise<void> = async () => {};
        let enqueues = 0;
        let registrations = 0;
        let writes = 0;
        const source = defineSource({
            ...base,
            capabilities: [
                base.capabilities[0],
                {
                    ...base.capabilities[1],
                    behavior: { ...base.capabilities[1].behavior, execution: "operation" },
                    bindings: base.capabilities[1].bindings.map((binding) => ({
                        ...binding,
                        response: { ...binding.response, successStatuses: [202] },
                    })),
                    authorize: () => guard(),
                },
            ],
        });
        const build = await compileSource(implementSource(source));
        const f = await sourceRuntimeFixture(build, secret);
        const claims = f.claims("notes.write", {
            actor: { kind: "administrator", subjectId: "stable-alias" },
            origin: {
                source: { sourceId: "example/origin", version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
                requested: { sourceId: "example/origin-api", version: "1.0.0", digest: `sha256:${"b".repeat(64)}` },
                capabilityId: "work.start",
                installationId: "origin-installation",
                credentialFingerprint: `sha256:${"c".repeat(64)}`,
            },
            rootRequestId: crypto.randomUUID(),
        });
        guard = async () => {
            if (change === "expire") {
                f.setClock(claims.expiresAt + 6);
            } else if (change === "revoke") {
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
                authorizeRecoveredOperation: async () => true,
                operations: {
                    register: (registration) => {
                        registrations++;
                        expect(registration.versions).toHaveLength(1);
                        expect(registration.versions[0]!.digest).toBe(build.source.digest);
                    },
                    enqueue: async (invocation) => {
                        enqueues++;
                        expect(invocation.providerId).toBe(f.options.scope.authorityId);
                        expect(invocation.instanceId).toBe(f.options.scope.instanceId);
                        expect(invocation.context.sourceInvocation).toEqual(claims);
                        return { operationId: crypto.randomUUID() };
                    },
                },
            },
        );
        const response = await runtime.fetch(
            new Request("https://notes.example.com/notes", {
                method: "POST",
                body: '{"text":"queued"}',
                headers: {
                    authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
                    "x-ulvia-request-id": claims.requestId,
                    "content-type": "application/json",
                },
            }),
        );
        expect(registrations).toBe(1);
        expect(response.status).toBe(change === "none" ? 202 : 403);
        expect(enqueues).toBe(change === "none" ? 1 : 0);
        expect(writes).toBe(0);
    }
});

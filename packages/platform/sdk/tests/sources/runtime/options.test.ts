import { expect, test } from "bun:test";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { compileNotes, notesSource } from "../support";
import { sourceRuntimeFixture } from "./fixture";

const secret = "native-source-options-test-key-with-adequate-length";

test("native receiver captures host policy, scope and reader methods before asynchronous mounting", async () => {
    const build = await compileNotes();
    const f = await sourceRuntimeFixture(build, secret);
    const claims = f.claims("notes.read");
    let calls = 0;
    f.options.authorize = async () => false;
    const mounting = createSource(
        build,
        {
            notes: {
                read: () => {
                    calls++;
                    return "private";
                },
                write: () => {},
            },
        },
        f.options,
    );
    f.options.authorize = async () => true;
    f.options.authenticate = async () => null;
    f.options.installations.get = async () => {
        throw new Error("Changed reader must not run");
    };
    Object.assign(f.options.scope, { siteId: "changed-by-caller" });
    const runtime = await mounting;
    const result = await runtime.fetch(
        new Request("https://notes.example.com/notes", {
            headers: {
                authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
                "x-ulvia-request-id": claims.requestId,
            },
        }),
    );
    expect(result.status).toBe(403);
    expect(calls).toBe(0);
    expect(f.reads).toEqual({ full: 1, metadata: 1 });
});

test("native configuration and durable adapters refuse before service factories initialize", async () => {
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
    let initialized = 0;
    const build = await compileSource(
        implementSource(source, {
            services: (_dependencies: {}) => {
                initialized++;
                return { notes: { read: () => "", write: () => {} } };
            },
        }),
    );
    const f = await sourceRuntimeFixture(build, secret);
    await expect(
        createSource(build, {}, {
            scope: { instanceId: "old-instance", siteId: "old-site" },
            authenticate: async () => null,
            authorize: async () => true,
        } as never),
    ).rejects.toThrow("current installation");
    await expect(createSource(build, {}, f.options)).rejects.toThrow("durable");
    await expect(
        createSource(build, {}, { ...f.options, operations: { register: true, enqueue: false } as never }),
    ).rejects.toThrow("adapter");
    await expect(
        createSource(
            build,
            {},
            {
                ...f.options,
                operations: { register: () => {}, enqueue: async () => ({ operationId: crypto.randomUUID() }) },
            },
        ),
    ).rejects.toThrow("recovered-worker authorization");
    expect(initialized).toBe(0);
});

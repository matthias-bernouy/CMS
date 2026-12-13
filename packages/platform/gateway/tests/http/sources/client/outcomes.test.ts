import { expect, test } from "bun:test";
import { sourceClientFixture, clientResponse, RESPONSE_ID } from "./fixture";

test("Gateway failures and declared destination errors retain distinct codes and server request IDs", async () => {
    const base = await sourceClientFixture();
    const capability = {
        ...base.capability,
        errors: [{ code: "BUSY", retryable: true }],
        bindings: [
            {
                ...base.capability.bindings[0]!,
                response: {
                    successStatuses: [200],
                    contentTypes: ["application/json"],
                    errorStatuses: { BUSY: 409 },
                },
            },
        ],
    };
    const f = await sourceClientFixture({ capabilities: [capability] });
    for (const [body, status, expected] of [
        [
            { failure: { code: "stale_route", retryable: true } },
            409,
            { kind: "gateway", code: "stale_route", retryable: true },
        ],
        [{ error: { code: "BUSY", retryable: true } }, 409, { kind: "declared", code: "BUSY", retryable: true }],
        [
            { failure: { code: "outcome_unknown", retryable: false } },
            409,
            { kind: "gateway", code: "outcome_unknown", retryable: false },
        ],
    ] as const) {
        const client = await f.create({ sendPinned: async () => clientResponse(body, status) });
        await expect(client.invoke(f.capability.id, {}, { authority: "source" })).rejects.toMatchObject({
            ...expected,
            requestId: RESPONSE_ID,
        });
    }
});

test("a dispatched command with a lost or invalid outcome is unknown and is never automatically retried", async () => {
    const base = await sourceClientFixture();
    const f = await sourceClientFixture({
        capabilities: [
            {
                ...base.capability,
                behavior: { effect: "command", execution: "sync", idempotency: "natural", sensitive: false },
                bindings: [{ ...base.capability.bindings[0]!, method: "POST" }],
            },
        ],
    });
    for (const invalid of [false, true]) {
        let attempts = 0;
        const client = await f.create({
            sendPinned: async () => {
                attempts++;
                if (invalid) {
                    return clientResponse("invalid boolean output");
                }
                throw new Error("Peer disconnected after accepting the command");
            },
        });
        await expect(client.invoke(f.capability.id, {}, { authority: "source" })).rejects.toMatchObject({
            kind: invalid ? "invalid_response" : "transport",
            code: "outcome_unknown",
            retryable: false,
            requestId: invalid ? RESPONSE_ID : undefined,
        });
        expect(attempts).toBe(1);
    }
});

test("malformed or compressed responses and redirects release their body without following another origin", async () => {
    for (const response of [
        () => new Response(null, { status: 302, headers: { location: "https://other.example.test" } }),
        () => clientResponse(true),
    ]) {
        const f = await sourceClientFixture();
        let attempts = 0;
        let cancelled = 0;
        const client = await f.create({
            sendPinned: async () => {
                attempts++;
                const base = response();
                const headers = new Headers(base.headers);
                if (base.ok) {
                    headers.set("content-encoding", "gzip");
                }
                return new Response(
                    new ReadableStream({
                        cancel() {
                            cancelled++;
                        },
                    }),
                    { status: base.status, headers },
                );
            },
        });
        await expect(client.invoke(f.capability.id, {}, { authority: "source" })).rejects.toMatchObject({
            kind: "invalid_response",
        });
        expect(attempts).toBe(1);
        expect(cancelled).toBe(1);
    }
});

test("missing identities and forged retryable unknown outcomes are invalid responses", async () => {
    const f = await sourceClientFixture();
    for (const make of [
        () => Response.json(true),
        () => clientResponse({ failure: { code: "outcome_unknown", retryable: true } }, 409),
        () => clientResponse({ failure: { code: "not_authorized", retryable: false }, extra: true }, 403),
        () => clientResponse({ error: { code: "UNDECLARED" } }, 409),
    ]) {
        const client = await f.create({ sendPinned: async () => make() });
        await expect(client.invoke(f.capability.id, {}, { authority: "source" })).rejects.toMatchObject({
            kind: "invalid_response",
        });
    }
});

test("first-byte deadlines release late responses even if injected network and cancellation hooks stall", async () => {
    const f = await sourceClientFixture();
    let cancelled = 0;
    let finish!: (response: Response) => void;
    const client = await f.create({
        firstByteTimeoutMs: 5,
        sendPinned: () =>
            new Promise((resolve) => {
                finish = resolve;
            }),
    });
    await expect(client.invoke(f.capability.id, {}, { authority: "source" })).rejects.toMatchObject({
        code: "transport_failure",
    });
    finish(
        new Response(
            new ReadableStream({
                cancel() {
                    cancelled++;
                    return new Promise(() => {});
                },
            }),
        ),
    );
    await Bun.sleep(0);
    expect(cancelled).toBe(1);
});

import { expect, test } from "bun:test";
import type { SourceClientInvocationOptions } from "@bernouy/cms-gateway/source/node";
import { sourceClientFixture, clientResponse } from "./fixture";

test("invalid authority, binding, input and idempotency refuse before any credential IO", async () => {
    const f = await sourceClientFixture();
    const client = await f.create();
    for (const options of [
        {},
        { authority: "provider" },
        { authority: "source", delegation: { ticket: "a".repeat(43), expiresAt: 9000 } },
        { authority: "delegated", delegation: { ticket: "invalid", expiresAt: 9000 } },
        { authority: "delegated", delegation: { ticket: "A".repeat(43), expiresAt: 1000 } },
        { authority: "source", bindingId: "missing" },
        { authority: "source", idempotencyKey: "unexpected" },
        { authority: "source", metadataOnly: true },
        { authority: "source", unknown: "field" },
    ]) {
        await expect(client.invoke(f.capability.id, {}, options as SourceClientInvocationOptions)).rejects.toThrow();
    }
    await expect(client.invoke(f.capability.id, { unknown: true }, { authority: "source" })).rejects.toThrow();
    await expect(
        client.invoke(
            f.capability.id,
            Object.defineProperty({}, "unknown", {
                enumerable: true,
                get() {
                    throw new Error("Input getter must not run");
                },
            }),
            { authority: "source" },
        ),
    ).rejects.toThrow();
    expect(f.calls.read).toBe(0);
    expect(f.sent).toHaveLength(0);
});

test("delegation expiry is checked again after DNS and cannot silently fall back to machine authority", async () => {
    const f = await sourceClientFixture();
    let now = 1000;
    const client = await f.create({
        now: () => now,
        resolveAddresses: async () => {
            now = 2000;
            return [{ address: "93.184.216.34", family: 4 }];
        },
    });
    await expect(
        client.invoke(
            f.capability.id,
            {},
            {
                authority: "delegated",
                delegation: { ticket: "A".repeat(43), expiresAt: 1500 },
            },
        ),
    ).rejects.toMatchObject({ code: "not_authorized" });
    expect(f.sent).toHaveLength(0);
});

test("mutable input, key, delegation and application metadata are captured before credential reads", async () => {
    const base = await sourceClientFixture();
    const capability = {
        ...base.capability,
        behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: false },
        input: { type: "object", properties: { title: { type: "string", maxLength: 100 } }, required: ["title"] },
        bindings: [{ ...base.capability.bindings[0]!, method: "POST", path: "/save", input: { body: true } }],
    };
    const f = await sourceClientFixture({ capabilities: [capability] });
    const input = { title: "captured" };
    const options = {
        authority: "delegated" as const,
        idempotencyKey: "captured-key",
        delegation: { ticket: "A".repeat(43), expiresAt: 9000 },
        requestContext: { headers: { "accept-language": "fr" } },
    };
    const originalGet = f.connections.get.bind(f.connections);
    f.connections.get = async (id) => {
        input.title = "mutated";
        options.idempotencyKey = "mutated-key";
        options.delegation.ticket = "B".repeat(43);
        options.requestContext.headers["accept-language"] = "en";
        return originalGet(id);
    };
    const client = await f.create();
    await expect(client.invoke(f.capability.id, input, { authority: "source" })).rejects.toThrow();
    expect(f.calls.read).toBe(0);
    expect((await client.invoke(f.capability.id, input, options)).kind).toBe("success");
    expect(f.sent[0]!.body).toBe('{"title":"captured"}');
    expect(f.sent[0]!.headers["idempotency-key"]).toBe("captured-key");
    expect(f.sent[0]!.headers["x-ulvia-delegation-ticket"]).toBe("A".repeat(43));
    expect(f.sent[0]!.headers["accept-language"]).toBe("fr");
});

test("dot-segment path parameters cannot escape the target Source path", async () => {
    const base = await sourceClientFixture();
    const capability = {
        ...base.capability,
        input: { type: "object", properties: { id: { type: "string", maxLength: 100 } }, required: ["id"] },
        bindings: [{ ...base.capability.bindings[0]!, path: "/items/{id}", input: { path: { id: "id" } } }],
    };
    const f = await sourceClientFixture({ capabilities: [capability] });
    const client = await f.create();
    for (const id of [".", ".."]) {
        await expect(client.invoke(f.capability.id, { id }, { authority: "source" })).rejects.toThrow();
    }
    expect(f.sent).toHaveLength(0);
});

test("an already aborted caller does not read credentials or reach the network", async () => {
    const f = await sourceClientFixture();
    const client = await f.create({ sendPinned: async () => clientResponse() });
    await expect(
        client.invoke(
            f.capability.id,
            {},
            {
                authority: "source",
                signal: AbortSignal.abort(new Error("Caller stopped")),
            },
        ),
    ).rejects.toThrow();
    expect(f.calls.read).toBe(0);
});

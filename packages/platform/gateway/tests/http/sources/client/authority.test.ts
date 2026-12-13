import { expect, test } from "bun:test";
import { sourceClientFixture, clientResponse } from "./fixture";
import { configuration } from "../connections/fixture";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

test("native return calls use exact API expectations, two fresh credential reads and no predecessor identity", async () => {
    const f = await sourceClientFixture();
    const client = await f.create();
    f.reset();
    const result = await client.invoke(f.capability.id, {}, { authority: "source" });
    expect(result).toMatchObject({ kind: "success", output: true });
    expect(f.calls.read).toBe(2);
    expect(f.routingCalls.source).toBe(0);
    expect(f.sent).toHaveLength(1);
    const wire = f.sent[0]!;
    expect(wire.url.href).toBe("https://cms.example.test/.cms/call/example/notes/available");
    expect(wire.address).toEqual({ address: "93.184.216.34", family: 4 });
    expect(wire.headers.authorization).toBe(`Bearer ${configuration().token}`);
    expect(wire.headers["x-ulvia-source-version"]).toBe(f.route.requested.version);
    expect(wire.headers["x-ulvia-source-digest"]).toBe(f.route.requested.digest);
    expect(Object.keys(wire.headers)).not.toContain("x-ulvia-provider-authority");
    expect(Object.keys(wire.headers)).not.toContain("x-ulvia-request-id");
});

test("rotation during DNS refuses before dispatch; the next call uses only the new origin and credential", async () => {
    const f = await sourceClientFixture();
    let rotated = false;
    const next = { ...configuration(2), gatewayOrigin: "https://next.example.test", token: "r".repeat(48) };
    const names: string[] = [];
    const client = await f.create({
        resolveAddresses: async (hostname) => {
            names.push(hostname);
            if (!rotated) {
                rotated = true;
                await f.connections.configure(next);
            }
            return [{ address: "93.184.216.34", family: 4 }];
        },
    });
    await expect(client.invoke(f.capability.id, {}, { authority: "source" })).rejects.toMatchObject({
        code: "not_authorized",
    });
    expect(f.sent).toHaveLength(0);
    await client.invoke(f.capability.id, {}, { authority: "source" });
    expect(names).toEqual(["cms.example.test", "next.example.test"]);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]!.url.origin).toBe(next.gatewayOrigin);
    expect(f.sent[0]!.headers.authorization).toBe(`Bearer ${next.token}`);
});

test("revoked and foreign persisted return realms cannot dispatch even with an identical opaque installation ID", async () => {
    for (const foreign of [false, true]) {
        const f = await sourceClientFixture();
        const client = await f.create({
            resolveAddresses: async () => {
                if (foreign) {
                    for (const [key, raw] of f.records) {
                        const state = JSON.parse(raw);
                        state.owner.instanceId = "other-cms";
                        f.records.set(key, canonicalizeIJson(state));
                    }
                } else {
                    await f.connections.revoke(configuration().installationId, 1);
                }
                return [{ address: "93.184.216.34", family: 4 }];
            },
        });
        await expect(client.invoke(f.capability.id, {}, { authority: "source" })).rejects.toThrow();
        expect(f.sent).toHaveLength(0);
    }
});

test("mixed or excessive DNS results cannot expose a return credential to a private socket", async () => {
    for (const addresses of [
        [
            { address: "93.184.216.34", family: 4 as const },
            { address: "10.0.0.1", family: 4 as const },
        ],
        Array.from({ length: 65 }, () => ({ address: "93.184.216.34", family: 4 as const })),
    ]) {
        const f = await sourceClientFixture();
        const client = await f.create({ resolveAddresses: async () => addresses });
        await expect(client.invoke(f.capability.id, {}, { authority: "source" })).rejects.toThrow();
        expect(f.calls.read).toBe(1);
        expect(f.sent).toHaveLength(0);
    }
});

test("factory captures network, clock and scoped credential methods before resolving ancestors", async () => {
    const f = await sourceClientFixture();
    const client = await f.create();
    f.connections.get = async () => {
        throw new Error("Changed method must not run");
    };
    Object.assign(f.options, { now: () => -1, sendPinned: async () => clientResponse(false) });
    expect(await client.invoke(f.capability.id, {}, { authority: "source" })).toMatchObject({ output: true });
});

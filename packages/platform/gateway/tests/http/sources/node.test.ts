import { expect, test } from "bun:test";
import { NodeSourceHttpNetwork } from "@bernouy/cms-gateway/source/node";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { sourceExchangeFixture, NOW, SECRET } from "./fixture";

test("native network resolves and pins before host authorization; large native leases keep exact scope", async () => {
    const f = await sourceExchangeFixture();
    const order: string[] = [];
    const address = { address: "93.184.216.34", family: 4 as const };
    const network = new NodeSourceHttpNetwork({
        nowSeconds: () => NOW,
        resolveAddresses: async () => {
            order.push("dns");
            return [address];
        },
        authorize: async (request) => {
            order.push("authority");
            address.address = "127.0.0.1";
            const token = signSourceInvocationToken(SECRET, request.claims);
            expect(token.length).toBeGreaterThan(4096);
            return { token };
        },
        sendPinned: async (request) => {
            order.push("send");
            expect(request.address.address).toBe("93.184.216.34");
            expect(request.url.origin).toBe("https://notes.example.com");
            expect(request.headers.authorization).toStartWith("Bearer ");
            return Response.json(true);
        },
    });
    const ancestry = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(64, "0"));
    expect(
        (
            await network.exchange({
                ...f.exchange,
                claims: {
                    ...f.exchange.claims,
                    actor: { kind: "user", subjectId: "authority-alias-".padEnd(128, "a") },
                    eventCausation: ancestry,
                },
            })
        ).status,
    ).toBe(200);
    expect(order).toEqual(["dns", "authority", "send"]);
});

test("native network refuses cross-tenant/pin/actor broker leases before dispatch", async () => {
    const f = await sourceExchangeFixture();
    let calls = 0;
    for (const patch of [
        { instanceId: "foreign-cms" },
        { siteId: "foreign-site" },
        { runtimeInstanceId: "foreign-runtime" },
        { accountId: "foreign-account" },
        { source: { ...f.exchange.claims.source, digest: `sha256:${"b".repeat(64)}` } },
        { requested: { ...f.exchange.claims.requested, version: "2.0.0" } },
        { actor: { kind: "system" as const, serviceId: "forged" } },
        { issuedAt: NOW + 1, expiresAt: NOW + 31 },
    ]) {
        const network = new NodeSourceHttpNetwork({
            nowSeconds: () => NOW,
            resolveAddresses: async () => [{ address: "93.184.216.34", family: 4 }],
            authorize: async (request) => ({
                token: signSourceInvocationToken(SECRET, { ...request.claims, ...patch }),
            }),
            sendPinned: async () => {
                calls++;
                return Response.json(true);
            },
        });
        await expect(network.exchange(f.exchange)).rejects.toHaveProperty("code", "not_authorized");
    }
    expect(calls).toBe(0);
});

test("unsafe origins, DNS, context collisions and reserved headers never reach the socket", async () => {
    const f = await sourceExchangeFixture();
    let authorizations = 0;
    let sends = 0;
    const network = new NodeSourceHttpNetwork({
        nowSeconds: () => NOW,
        resolveAddresses: async () => [{ address: "169.254.169.254", family: 4 }],
        authorize: async (request) => {
            authorizations++;
            return { token: signSourceInvocationToken(SECRET, request.claims) };
        },
        sendPinned: async () => {
            sends++;
            return Response.json(true);
        },
    });
    for (const patch of [
        {},
        { origin: "http://public.example.com" },
        { pathAndQuery: "//foreign.example.com/path" },
        { headers: { authorization: "injected" } },
        { boundHeaderNames: ["authorization"] },
    ]) {
        await expect(network.exchange({ ...f.exchange, ...patch })).rejects.toThrow();
    }
    expect({ authorizations, sends }).toEqual({ authorizations: 0, sends: 0 });
    expect(() => new NodeSourceHttpNetwork({ resolveToken: async () => SECRET } as never)).toThrow("broker");
});

test("a native lease expiring during the final host fence is refused before dispatch", async () => {
    const f = await sourceExchangeFixture();
    let now = NOW;
    let sends = 0;
    const network = new NodeSourceHttpNetwork({
        nowSeconds: () => now,
        resolveAddresses: async () => [{ address: "93.184.216.34", family: 4 }],
        authorize: async (request) => ({ token: signSourceInvocationToken(SECRET, request.claims) }),
        sendPinned: async () => {
            sends++;
            return Response.json(true);
        },
    });
    await expect(
        network.exchange({
            ...f.exchange,
            authorizeDispatch: async () => {
                now += 60;
            },
        }),
    ).rejects.toHaveProperty("code", "not_authorized");
    expect(sends).toBe(0);
});

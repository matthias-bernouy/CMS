import { expect, test } from "bun:test";
import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import { sourceHttpFixture, NOW } from "./fixture";

test("native transport preserves exact Source, tenant, audience and binding without manifests", async () => {
    const f = await sourceHttpFixture();
    let exchanges = 0;
    const transport = new SourceHttpTransport({
        nowSeconds: () => NOW,
        network: {
            exchange: async (request) => {
                exchanges++;
                expect(request.claims).toMatchObject({
                    instanceId: f.scope.instanceId,
                    siteId: f.scope.siteId,
                    runtimeInstanceId: "runtime:instance",
                    accountId: "account:one",
                    source: f.route.requested,
                    requested: f.route.requested,
                    authorityDigest: f.route.installation.authorityDigest,
                    binding: { id: "http", transport: "http" },
                });
                expect(request.method).toBe("GET");
                expect(request.pathAndQuery).toBe("/available");
                expect(Object.hasOwn(request, "providerTokenRef")).toBe(false);
                return Response.json(true);
            },
        },
    });
    expect(await transport.send(f.request)).toMatchObject({ kind: "success", output: true });
    for (const patch of [
        { input: { unknown: true } },
        { capabilityId: "absent" },
        { bindingId: "absent" },
        { idempotencyKey: "unexpected" },
    ]) {
        await expect(transport.send({ ...f.request, ...patch })).rejects.toHaveProperty("code", "invalid_input");
    }
    expect(exchanges).toBe(1);
});

test("native output refuses wrong status/schema, redirects, encoding and undeclared response effects", async () => {
    const f = await sourceHttpFixture();
    for (const response of [
        Response.json("not-a-boolean"),
        Response.json(true, { status: 201 }),
        new Response(null, { status: 302, headers: { location: "https://elsewhere.test" } }),
        Response.json(true, { headers: { "content-encoding": "gzip" } }),
        Response.json({ error: { code: "UNDECLARED" } }, { status: 400 }),
    ]) {
        const transport = new SourceHttpTransport({
            nowSeconds: () => NOW,
            network: { exchange: async () => response },
        });
        await expect(transport.send(f.request)).rejects.toHaveProperty("code", "invalid_source_response");
    }
});

test("native transport snapshots input and actor before an asynchronous network exchange", async () => {
    const f = await sourceHttpFixture();
    const actor = { kind: "user" as const, subjectId: "original-alias" };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const transport = new SourceHttpTransport({
        nowSeconds: () => NOW,
        network: {
            exchange: async (request) => {
                await gate;
                expect(request.claims.actor).toEqual({ kind: "user", subjectId: "original-alias" });
                return Response.json(true);
            },
        },
    });
    const pending = transport.send({ ...f.request, actor });
    actor.subjectId = "changed-by-caller";
    release();
    expect(await pending).toMatchObject({ output: true });
});

test("millisecond delegation deadlines are shortened to the second-resolution wire lease", async () => {
    const f = await sourceHttpFixture();
    const transport = new SourceHttpTransport({
        nowSeconds: () => NOW,
        network: {
            exchange: async (request) => {
                expect(request.claims.expiresAt).toBe(NOW + 29);
                expect(request.claims.delegation).toEqual({ ticket: "t".repeat(43), expiresAt: (NOW + 29) * 1000 });
                return Response.json(true);
            },
        },
    });
    expect(
        await transport.send({
            ...f.request,
            leaseExpiresAt: (NOW + 29) * 1000 + 631,
            delegation: { ticket: "t".repeat(43), expiresAt: (NOW + 29) * 1000 + 631 },
        }),
    ).toMatchObject({ kind: "success" });
    await expect(
        transport.send({ ...f.request, delegation: { ticket: "t".repeat(43), expiresAt: "123" as never } }),
    ).rejects.toThrow("delegation deadline");
});

import { expect, test } from "bun:test";
import { sourceCallerFixture } from "./fixture";

test.each([
    { instanceId: "foreign" },
    { siteId: "foreign" },
    { source: { sourceId: "foreign/source", version: "1.0.0", digest: `sha256:${"a".repeat(64)}` } },
])("scoped Source calls refuse foreign contexts before state IO: %j", async (patch) => {
    const f = await sourceCallerFixture();
    await expect(
        f.caller.invoke(
            { sourceInvocation: { ...f.claims, ...patch } },
            "example/target",
            "read",
            {},
            { authority: "source" },
        ),
    ).rejects.toThrow();
    expect(Object.values(f.calls).every((count) => count === 0)).toBe(true);
    expect(f.state).not.toHaveBeenCalled();
    expect(f.invoke).not.toHaveBeenCalled();
});

test("delegated Source calls never fall back to machine identity after expiry or missing delegation", async () => {
    const f = await sourceCallerFixture();
    const { delegation: _delegation, ...without } = f.claims;
    await expect(
        f.caller.invoke({ sourceInvocation: without }, "example/target", "read", {}, { authority: "delegated" }),
    ).rejects.toThrow("missing or expired");
    expect(f.state).not.toHaveBeenCalled();
    f.hooks.state = async () => {
        f.setClock(f.claims.delegation!.expiresAt);
    };
    await expect(
        f.caller.invoke({ sourceInvocation: f.claims }, "example/target", "read", {}, { authority: "delegated" }),
    ).rejects.toThrow("return authority");
    expect(f.invoke).not.toHaveBeenCalled();
    const result = await f.caller.invoke(
        { sourceInvocation: f.claims },
        "example/target",
        "read",
        {},
        { authority: "source" },
    );
    expect(result.kind).toBe("success");
    expect(f.invoke.mock.calls[0]![0]).not.toHaveProperty("delegationTicket");
});

test.each(["revoked", "foreign", "missing", "changed"])(
    "Source calls reject %s origin return authority",
    async (problem) => {
        const f = await sourceCallerFixture();
        if (problem === "missing") {
            f.setCredential(null);
        }
        if (problem === "revoked") {
            f.setCredential({ ...f.credential(), status: "revoked" });
        }
        if (problem === "foreign") {
            f.setCredential({ ...f.credential(), identity: { ...f.credential().identity, siteId: "foreign" } });
        }
        if (problem === "changed") {
            f.claims = { ...f.claims, authorityDigest: `sha256:${"f".repeat(64)}` };
        }
        await expect(
            f.caller.invoke({ sourceInvocation: f.claims }, "example/target", "read", {}, { authority: "source" }),
        ).rejects.toThrow();
        expect(f.invoke).not.toHaveBeenCalled();
    },
);

test("Source authority checks retain causation and current return identity, without dispatch", async () => {
    const f = await sourceCallerFixture();
    await f.caller.assertAuthorized({ sourceInvocation: f.claims }, "example/target", "read", {
        authority: "delegated",
    });
    expect(f.authorize.mock.calls[0]![0]).toMatchObject({
        ...f.scope,
        sourceId: "example/target",
        capabilityId: "read",
        eventCausation: f.claims.eventCausation,
        actor: {
            kind: "source",
            source: f.claims.source,
            installationId: f.claims.installationId,
            credentialFingerprint: f.credential().fingerprint,
        },
        delegationTicket: f.claims.delegation!.ticket,
    });
    expect(f.invoke).not.toHaveBeenCalled();
});

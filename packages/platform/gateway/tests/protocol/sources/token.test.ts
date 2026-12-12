import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
    sourceInvocationKeyId,
    readSourceInvocationKeyId,
    signSourceInvocationToken,
    verifySourceInvocationToken,
} from "@bernouy/cms-gateway/source/protocol";
import { signProviderInvocationToken, verifyProviderInvocationToken } from "@bernouy/cms-gateway/protocol";
import { invocationFixture, SECRET, NOW } from "./fixture";

test("native token preserves exact Source, approval, tenant, account, audience and binding", async () => {
    const { claims } = await invocationFixture();
    const token = signSourceInvocationToken(SECRET, claims);
    expect(verifySourceInvocationToken(token, SECRET, NOW)).toEqual(claims);
    expect(Object.isFrozen(verifySourceInvocationToken(token, SECRET, NOW).source)).toBe(true);
    expect(readSourceInvocationKeyId(token)).toBe(sourceInvocationKeyId(SECRET));
    expect(token).not.toContain(SECRET);
    expect(token.length).toBeLessThanOrEqual(8192);
    const events = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(64, "0"));
    const traced = {
        ...claims,
        eventCausation: events,
        trace: { traceId: crypto.randomUUID(), spanId: claims.requestId },
    };
    expect(verifySourceInvocationToken(signSourceInvocationToken(SECRET, traced), SECRET, NOW)).toEqual(traced);
});

test("native and predecessor protocols are cryptographically separate and never accept each other", async () => {
    const { claims } = await invocationFixture();
    const native = signSourceInvocationToken(SECRET, claims);
    const old = signProviderInvocationToken(SECRET, {
        version: 1,
        requestId: claims.requestId,
        instanceId: claims.runtimeInstanceId,
        contractId: claims.source.sourceId,
        contractVersion: claims.source.version,
        capabilityId: claims.capabilityId,
        issuedAt: NOW,
        expiresAt: NOW + 30,
    });
    expect(() => verifySourceInvocationToken(old, SECRET, NOW)).toThrow();
    expect(() => verifyProviderInvocationToken(native, SECRET, NOW)).toThrow();
    const [header, payload] = native.split(".");
    const wrongDomain = createHmac("sha256", SECRET)
        .update(`ulvia-provider-invocation-v1\0${header}.${payload}`)
        .digest("base64url");
    expect(() => verifySourceInvocationToken(`${header}.${payload}.${wrongDomain}`, SECRET, NOW)).toThrow("signature");
});

test("native tokens refuse tampering, wrong keys, expiry, malformed encodings and invalid clocks", async () => {
    const { claims } = await invocationFixture();
    const token = signSourceInvocationToken(SECRET, claims);
    const pieces = token.split(".");
    pieces[2] = `${pieces[2]![0] === "a" ? "b" : "a"}${pieces[2]!.slice(1)}`;
    expect(() => verifySourceInvocationToken(pieces.join("."), SECRET, NOW)).toThrow("signature");
    expect(() => verifySourceInvocationToken(token, `${SECRET}-rotated`, NOW)).toThrow("key mismatch");
    expect(() => verifySourceInvocationToken(token, SECRET, NOW + 36)).toThrow("Expired");
    expect(() => verifySourceInvocationToken(token, SECRET, NOW - 6)).toThrow("Expired");
    for (const now of [-1, Number.NaN, Number.MAX_SAFE_INTEGER, NOW + 0.1]) {
        expect(() => verifySourceInvocationToken(token, SECRET, now)).toThrow();
    }
    for (const value of ["", token + "=", token + ".extra", "x".repeat(8193), ".".repeat(3)]) {
        expect(() => readSourceInvocationKeyId(value)).toThrow();
    }
    for (const secret of ["short", "x".repeat(513), " ".repeat(32), "é".repeat(32)]) {
        expect(() => signSourceInvocationToken(secret, claims)).toThrow();
    }
});

test("valid signatures cannot hide duplicate JSON fields or unexpected wire claims", async () => {
    const { claims } = await invocationFixture();
    const token = signSourceInvocationToken(SECRET, claims);
    const [header] = token.split(".");
    const unsignedPayloads = [
        `{"protocol":"ulvia-source-invocation/v1",${JSON.stringify(claims).slice(1)}`,
        JSON.stringify({ ...claims, providerId: "legacy/authority" }),
    ];
    for (const json of unsignedPayloads) {
        const payload = Buffer.from(json).toString("base64url");
        const signature = createHmac("sha256", SECRET)
            .update(`ulvia-source-invocation-v1\0${header}.${payload}`)
            .digest("base64url");
        expect(() => verifySourceInvocationToken(`${header}.${payload}.${signature}`, SECRET, NOW)).toThrow();
    }
});

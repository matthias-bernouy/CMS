import { expect, test } from "bun:test";
import {
    parseSourceInvocationClaims,
    signSourceInvocationToken,
    verifySourceInvocationToken,
} from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationActor } from "@bernouy/cms-gateway/source/protocol";
import { invocationFixture, SECRET, NOW } from "./fixture";

test("native claims require every current scope field without defaults or predecessor aliases", async () => {
    const { claims } = await invocationFixture();
    for (const field of Object.keys(claims)) {
        const value = { ...claims };
        Reflect.deleteProperty(value, field);
        expect(() => parseSourceInvocationClaims(value), field).toThrow();
    }
    const invalid = [
        { contractId: "example/notes" },
        { providerId: "example/authority" },
        { protocol: "ulvia-provider/v1" },
        { source: { ...claims.source, contractId: "example/notes" } },
        { requested: { ...claims.requested, version: "latest" } },
        { runtimeInstanceId: "foreign audience with spaces" },
        { authorityDigest: "sha256:wrong" },
        { binding: { id: "http", transport: "archived" } },
        { binding: { id: "http" } },
        { issuedAt: NOW + 30 },
        { expiresAt: NOW + 31 },
        { expiresAt: NOW + 0.1 },
        { issuedAt: -1 },
        { expiresAt: Number.POSITIVE_INFINITY },
        { capabilityId: "x".repeat(129) },
        { siteId: "x".repeat(129) },
        { trace: { traceId: crypto.randomUUID(), spanId: crypto.randomUUID() } },
        { eventCausation: Array(33).fill("a".repeat(64)) },
        { eventCausation: ["bad"] },
        { actor: { kind: "anonymous", subjectId: "smuggled" } },
        { actor: { kind: "user" } },
        { actor: { kind: "source", installationId: "opaque-without-source" } },
        { actor: { kind: "system", serviceId: "worker", subjectId: "smuggled" } },
    ];
    for (const patch of invalid) {
        expect(() => parseSourceInvocationClaims({ ...claims, ...patch })).toThrow();
    }
});

test("explicit browser, system and exact Source actors roundtrip independently", async () => {
    const { claims } = await invocationFixture();
    const actors: SourceInvocationActor[] = [
        { kind: "anonymous" },
        { kind: "user", subjectId: "authority-wide-alias" },
        { kind: "administrator", subjectId: "administrator-alias" },
        { kind: "system", serviceId: "worker" },
        {
            kind: "source",
            source: claims.source,
            installationId: "retained-caller-id",
            credentialFingerprint: `sha256:${"a".repeat(64)}`,
        },
    ];
    for (const actor of actors) {
        const value = { ...claims, actor, connectionId: "retained-connection-id" };
        expect(verifySourceInvocationToken(signSourceInvocationToken(SECRET, value), SECRET, NOW)).toEqual(value);
    }
});

test("delegation provenance remains closed and cannot mix machine, system or root-ticket authority", async () => {
    const { claims } = await invocationFixture();
    const origin = {
        source: claims.source,
        installationId: "caller",
        credentialFingerprint: `sha256:${"b".repeat(64)}`,
        requested: { ...claims.requested, sourceId: "example/root-api" },
        capabilityId: "notes.available",
    };
    const delegated = {
        ...claims,
        actor: { kind: "user" as const, subjectId: "root-actor-alias" },
        origin,
        rootRequestId: crypto.randomUUID(),
    };
    expect(verifySourceInvocationToken(signSourceInvocationToken(SECRET, delegated), SECRET, NOW)).toEqual(delegated);
    const lease = { ticket: "a".repeat(43), expiresAt: (NOW + 20) * 1000 };
    const root = { ...claims, delegation: lease };
    expect(verifySourceInvocationToken(signSourceInvocationToken(SECRET, root), SECRET, NOW)).toEqual(root);
    for (const value of [
        { ...claims, origin },
        { ...claims, rootRequestId: crypto.randomUUID() },
        { ...delegated, actor: { kind: "system", serviceId: "worker" } },
        { ...delegated, actor: { kind: "source", ...origin } },
        { ...delegated, delegation: lease },
        {
            ...delegated,
            origin: {
                source: origin.source,
                installationId: origin.installationId,
                credentialFingerprint: origin.credentialFingerprint,
            },
        },
        { ...delegated, origin: { ...origin, requested: undefined } },
        { ...delegated, origin: { ...origin, capabilityId: "invalid capability" } },
        { ...root, actor: { kind: "source", ...origin } },
        { ...root, delegation: { ...lease, expiresAt: (NOW + 31) * 1000 } },
        { ...root, delegation: { ...lease, expiresAt: NOW * 1000 } },
        { ...root, delegation: { ...lease, ticket: "bad" } },
    ]) {
        expect(() => parseSourceInvocationClaims(value)).toThrow();
    }
});

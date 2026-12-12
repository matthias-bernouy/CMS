import { expect, test } from "bun:test";
import { parseSourceDelegationRecord, sourceDelegationHash } from "cms-gateway/access/sources/core/records";
import { delegationFixture, ticket } from "./fixture";
import { createHash } from "node:crypto";

test("native delegation records require exact scopes, browser revisions, pins and mandatory v1 evidence", async () => {
    const f = await delegationFixture();
    expect(parseSourceDelegationRecord(f.scope, f.record)).toEqual(f.record);
    for (const patch of [
        { format: "ulvia-delegation/v1" },
        { instanceId: "foreign-cms" },
        { siteId: "foreign-site" },
        { actor: { kind: "administrator", subjectId: "global-user" } },
        { actor: { kind: "system", serviceId: "job" } },
        { expiresAt: f.record.createdAt + 30_001 },
        { expiresAt: f.record.createdAt },
        { selectionState: { ...f.record.selectionState, instanceId: "foreign-cms" } },
        { target: { ...f.record.target, authorityDigest: "invalid" } },
        { providerId: "example/legacy" },
        { unknown: "x".repeat(16_384) },
    ]) {
        expect(() => parseSourceDelegationRecord(f.scope, { ...f.record, ...patch })).toThrow();
    }
    for (const name of Object.keys(f.record)) {
        const value = { ...f.record } as Record<string, unknown>;
        delete value[name];
        expect(() => parseSourceDelegationRecord(f.scope, value)).toThrow();
    }
});

test("native bearer hashes use their own domain and canonical 32-byte encoding", () => {
    const native = sourceDelegationHash(ticket());
    const prior = `sha256:${createHash("sha256").update(`ulvia-delegation-v1\0${ticket()}`).digest("hex")}`;
    expect(native).not.toBe(prior);
    expect(native).toMatch(/^sha256:[a-f0-9]{64}$/u);
    for (const value of ["", "a".repeat(42), "a".repeat(44), "a".repeat(43), "a".repeat(42) + "="]) {
        expect(() => sourceDelegationHash(value)).toThrow();
    }
});

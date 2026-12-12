import { expect, test } from "bun:test";
import {
    prepareSourceInvocationVerifier,
    verifySourceInvocationToken,
    signSourceInvocationToken,
} from "@bernouy/cms-gateway/source/protocol";
import { invocationFixture, NOW, SECRET, stored } from "./fixture";

test("persisted-intent preflight ignores expiry only; ordinary wire and live checks still refuse", async () => {
    const f = await invocationFixture();
    const verifier = await prepareSourceInvocationVerifier(f.source, { get: async () => null }, f.scope);
    const later = NOW + 300;
    expect(() => verifier.checkClaims(f.claims, later)).toThrow("Expired");
    expect(() => verifier.check(f.claims, f.current, later)).toThrow("Expired");
    expect(() => verifySourceInvocationToken(signSourceInvocationToken(SECRET, f.claims), SECRET, later)).toThrow(
        "Expired",
    );
    expect(verifier.checkRecordedClaims(f.claims, later)).toEqual(f.claims);
    expect(verifier.checkRecorded(f.claims, f.current, later).claims).toEqual(f.claims);
    for (const patch of [
        { instanceId: "another-cms" },
        { siteId: "another-site" },
        { runtimeInstanceId: "another-runtime" },
        { requested: { ...f.claims.requested, digest: `sha256:${"f".repeat(64)}` } },
        { capabilityId: "notes.absent" },
        { binding: { id: "missing", transport: "http" } },
        { issuedAt: later + 6, expiresAt: later + 30 },
    ]) {
        expect(() => verifier.checkRecordedClaims({ ...f.claims, ...patch }, later)).toThrow();
    }
    expect(() => verifier.checkRecorded(f.claims, stored({ ...f.installation, status: "revoked" }), later)).toThrow();
    expect(() =>
        verifier.checkRecorded(f.claims, stored({ ...f.installation, credentialRef: "${ROTATED_FORWARD}" }), later),
    ).toThrow();
});

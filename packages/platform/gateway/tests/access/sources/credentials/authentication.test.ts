import { expect, test } from "bun:test";
import { SourceCredentialAuthenticator } from "@bernouy/cms-gateway/source/credentials";
import { authenticationFixture, FORWARD_KEY, RETURN_KEY } from "./fixture";

test("native authentication proves forward calls, derives return actors and separates technical report proof from invocation", async () => {
    const f = await authenticationFixture();
    const claims = f.claims();
    expect(await f.authenticator.authenticateInvocation(f.token(claims))).toMatchObject({
        claims,
        installation: f.row(),
        credential: { identity: f.forward.identity },
    });
    expect(await f.authenticator.authenticateReturn(RETURN_KEY)).toMatchObject({
        actor: {
            kind: "source",
            source: f.installation.approval.source,
            installationId: f.installation.id,
            credentialFingerprint: f.returning.fingerprint,
        },
    });
    expect(await f.authenticator.authenticateReturn(FORWARD_KEY)).toBeNull();
    expect(await f.authenticator.authenticateInvocation(FORWARD_KEY)).toBeNull();
    expect(await f.authenticator.authenticateReport(RETURN_KEY)).toBeNull();
    expect(await f.authenticator.authenticateReport(FORWARD_KEY)).toMatchObject({ identity: f.forward.identity });
    const returned = await f.authenticator.authenticateReturn(RETURN_KEY);
    expect(JSON.stringify(returned)).not.toContain(RETURN_KEY);
    expect(JSON.stringify(returned)).not.toContain(FORWARD_KEY);
});

test("malformed leases and valid signatures with foreign tenant, Source or installation scope never open a runtime", async () => {
    const f = await authenticationFixture();
    expect(await f.authenticator.authenticateInvocation("invalid-token")).toBeNull();
    expect(f.calls.key).toBe(0);
    for (const patch of [
        { instanceId: "foreign-cms" },
        { siteId: "foreign-site" },
        { installationId: "foreign-installation" },
        { source: { ...f.installation.approval.source, sourceId: "example/foreign" } },
    ]) {
        expect(await f.authenticator.authenticateInvocation(f.token(f.claims(patch)))).toBeNull();
    }
    const token = f.token(f.claims());
    expect(
        await f.authenticator.authenticateInvocation(token.slice(0, -1) + (token.endsWith("a") ? "b" : "a")),
    ).toBeNull();
    expect(f.calls.installation).toBe(0);
    expect(f.calls.active).toBe(0);
});

test("current realm, installation status, approval and credential reference govern authentication; report proof grants no execution", async () => {
    for (const status of ["disabled", "revoked"] as const) {
        const f = await authenticationFixture();
        const token = f.token(f.claims());
        f.change((row) => ({ ...row, installation: { ...row.installation, status } }));
        expect(await f.authenticator.authenticateInvocation(token)).toBeNull();
        expect(await f.authenticator.authenticateReturn(RETURN_KEY)).toBeNull();
        expect(await f.authenticator.authenticateReport(FORWARD_KEY)).not.toBeNull();
    }
    const f = await authenticationFixture();
    f.hooks.active = false;
    expect(await f.authenticator.authenticateInvocation(f.token(f.claims()))).toBeNull();
    expect(await f.authenticator.authenticateReturn(RETURN_KEY)).toBeNull();
    expect(f.calls.installation).toBe(0);
    expect(await f.authenticator.authenticateReport(FORWARD_KEY)).not.toBeNull();
});

test("callbacks are captured and corrupted host state fails without falling back to another credential or protocol", async () => {
    const f = await authenticationFixture();
    const authenticator = new SourceCredentialAuthenticator(f.options);
    Object.assign(f.options.credentials, { findByKeyId: async () => null });
    expect(await authenticator.authenticateInvocation(f.token(f.claims()))).not.toBeNull();
    Object.assign(f.forward, { fingerprint: `sha256:${"a".repeat(64)}` });
    await expect(authenticator.authenticateInvocation(f.token(f.claims()))).rejects.toThrow("material");
});

test("authentication reads exact current records without catalogue IO and report proof does not read installation or realm state", async () => {
    for (const mode of ["forward", "return", "report"] as const) {
        const f = await authenticationFixture();
        const result =
            mode === "forward"
                ? await f.authenticator.authenticateInvocation(f.token(f.claims()))
                : mode === "return"
                  ? await f.authenticator.authenticateReturn(RETURN_KEY)
                  : await f.authenticator.authenticateReport(FORWARD_KEY);
        expect(result).not.toBeNull();
        expect(f.calls).toEqual({
            key: 1,
            state: mode === "report" ? 1 : 2,
            installation: mode === "report" ? 0 : 1,
            metadata: mode === "report" ? 0 : 2,
            active: mode === "report" ? 0 : 3,
        });
    }
});

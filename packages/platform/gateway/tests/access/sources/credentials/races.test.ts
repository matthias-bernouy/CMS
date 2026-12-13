import { expect, test } from "bun:test";
import { SourceCredentialAuthenticator } from "@bernouy/cms-gateway/source/credentials";
import { authenticationFixture, FORWARD_KEY, RETURN_KEY } from "./fixture";

test("credential revocation during installation lookup invalidates both directions before returning authenticated identity", async () => {
    for (const direction of ["forward", "return"] as const) {
        const f = await authenticationFixture();
        const token = f.token(f.claims());
        f.hooks.beforeInstallation = async () => {
            f.states.set(direction, { ...f.states.get(direction)!, revision: 2, status: "revoked" });
        };
        expect(
            await (direction === "forward"
                ? f.authenticator.authenticateInvocation(token)
                : f.authenticator.authenticateReturn(RETURN_KEY)),
        ).toBeNull();
    }
});

test("approval/revision changes during the key fence refuse authentication and disabling the realm during IO takes effect", async () => {
    for (const changed of ["approval", "observation", "realm"] as const) {
        const f = await authenticationFixture();
        const token = f.token(f.claims());
        f.hooks.beforeState = async () => {
            if (changed === "realm") {
                f.hooks.active = false;
            } else {
                f.change((row) => ({
                    ...row,
                    revision: row.revision + 1,
                    installation:
                        changed === "approval"
                            ? { ...row.installation, configuration: { changed: true } }
                            : row.installation,
                }));
            }
        };
        expect(await f.authenticator.authenticateInvocation(token)).toBeNull();
    }
});

test("a native lease expiring during authenticated store IO cannot open its runtime", async () => {
    const f = await authenticationFixture();
    const token = f.token(f.claims());
    f.hooks.beforeInstallation = async () => {
        f.advance(60);
    };
    expect(await f.authenticator.authenticateInvocation(token)).toBeNull();
});

test("immutable key references bind current approvals and return actors use the currently approved exact Source pin", async () => {
    for (const direction of ["forward", "return"] as const) {
        const f = await authenticationFixture();
        const token = f.token(f.claims());
        f.change((row) => ({
            ...row,
            installation: {
                ...row.installation,
                [direction === "forward" ? "credentialRef" : "gatewayCredentialRef"]: "${REVIEWED_REPLACEMENT_KEY}",
            },
        }));
        expect(
            await (direction === "forward"
                ? f.authenticator.authenticateInvocation(token)
                : f.authenticator.authenticateReturn(RETURN_KEY)),
        ).toBeNull();
    }
    const f = await authenticationFixture();
    const source = { ...f.installation.approval.source, version: "2.0.0", digest: `sha256:${"c".repeat(64)}` };
    f.change((row) => ({
        ...row,
        installation: { ...row.installation, approval: { ...row.installation.approval, source } },
    }));
    expect(await f.authenticator.authenticateReturn(RETURN_KEY)).toHaveProperty("actor.source", source);
});

test("account, audience, exact release and authority digest remain mandatory even with a valid scoped signature", async () => {
    const f = await authenticationFixture();
    for (const patch of [
        { runtimeInstanceId: "another-runtime" },
        { accountId: "another-account" },
        { authorityDigest: `sha256:${"b".repeat(64)}` },
        { source: { ...f.installation.approval.source, version: "2.0.0" } },
    ]) {
        expect(await f.authenticator.authenticateInvocation(f.token(f.claims(patch)))).toBeNull();
    }
});

test("report proof can precede installation approval and never falls back to execution or Source return authority", async () => {
    const f = await authenticationFixture();
    const authenticator = new SourceCredentialAuthenticator({
        ...f.options,
        installations: { ...f.options.installations, get: async () => null },
    });
    expect(await authenticator.authenticateReport(FORWARD_KEY)).not.toBeNull();
    expect(await authenticator.authenticateInvocation(f.token(f.claims()))).toBeNull();
    expect(await authenticator.authenticateReturn(RETURN_KEY)).toBeNull();
});

test("malformed activity proofs and future installation clocks cannot authenticate a Source", async () => {
    const f = await authenticationFixture();
    const malformed = new SourceCredentialAuthenticator({ ...f.options, active: async () => "false" as never });
    expect(await malformed.authenticateReturn(RETURN_KEY)).toBeNull();
    f.change((row) => ({ ...row, installation: { ...row.installation, updatedAt: "2026-12-13T00:00:00Z" } }));
    expect(await f.authenticator.authenticateReturn(RETURN_KEY)).toBeNull();
});

test("the final credential fence runs after asynchronous realm and installation metadata checks", async () => {
    const f = await authenticationFixture();
    f.hooks.beforeMetadata = async () => {
        await Bun.sleep(1);
        f.states.set("forward", { ...f.states.get("forward")!, revision: 2, status: "revoked" });
    };
    expect(await f.authenticator.authenticateInvocation(f.token(f.claims()))).toBeNull();
});

test("a fresh identical observation restarts both credential fences and cannot hide key revocation", async () => {
    for (const revoke of [true, false]) {
        const f = await authenticationFixture();
        f.change((row) => ({ ...row, observation: { observedAt: "2026-12-12T00:00:00Z", report: f.report } }));
        f.hooks.beforeMetadata = async () => {
            if (f.calls.metadata === 1) {
                f.change((row) => ({
                    ...row,
                    revision: row.revision + 1,
                    observation: { observedAt: "2026-12-12T00:00:01Z", report: f.report },
                }));
            } else if (revoke && f.calls.metadata === 3) {
                f.states.set("forward", { ...f.states.get("forward")!, revision: 2, status: "revoked" });
            }
        };
        const actor = await f.authenticator.authenticateInvocation(f.token(f.claims()));
        expect(Boolean(actor)).toBe(!revoke);
        expect(f.calls.installation).toBe(2);
        expect(f.calls.metadata).toBe(3);
    }
});

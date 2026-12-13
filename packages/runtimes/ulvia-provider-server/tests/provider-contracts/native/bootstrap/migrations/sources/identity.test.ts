import { expect, test } from "bun:test";
import { officialSourceIdentity } from "../../../../../../src/runtime/instances/system/execution/sources/identity";

test("official runtime audiences remain stable while credential slots distinguish full scoped installation identities", () => {
    const ref = {
        instanceId: "instance:one",
        siteId: "default",
        sourceId: "ulvia/cms.content",
        installationId: "retained-id",
    };
    const original = officialSourceIdentity(ref);
    expect(original).toEqual(officialSourceIdentity({ ...ref }));
    expect(Object.isFrozen(original)).toBe(true);
    expect(original.runtimeInstanceId).toMatch(/^source-[a-f0-9]{64}$/u);
    expect(original.credentialRef).toMatch(/^\$\{SOURCE_FORWARD_[A-F0-9]{64}\}$/u);
    expect(original.gatewayCredentialRef).toMatch(/^\$\{SOURCE_RETURN_[A-F0-9]{64}\}$/u);
    const replacement = officialSourceIdentity({ ...ref, installationId: "another-installation" });
    expect(replacement.runtimeInstanceId).toBe(original.runtimeInstanceId);
    expect(replacement.credentialRef).not.toBe(original.credentialRef);
    expect(replacement.gatewayCredentialRef).not.toBe(original.gatewayCredentialRef);
    for (const change of [
        { instanceId: "instance:two" },
        { siteId: "another-site" },
        { sourceId: "elsewhere/cms.content" },
        { sourceId: "ulvia/cms.files" },
    ]) {
        const next = officialSourceIdentity({ ...ref, ...change });
        expect(next.runtimeInstanceId).not.toBe(original.runtimeInstanceId);
        expect(next.credentialRef).not.toBe(original.credentialRef);
        expect(next.gatewayCredentialRef).not.toBe(original.gatewayCredentialRef);
    }
    expect(() => officialSourceIdentity({ ...ref, sourceId: "invalid" })).toThrow();
    expect(() => officialSourceIdentity({ ...ref, instanceId: "bad\0scope" })).toThrow();
});

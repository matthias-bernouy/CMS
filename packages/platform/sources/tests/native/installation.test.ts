import { expect, test } from "bun:test";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { parseSourceInstallation, validateSourceInstallation, assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { nativeStateFixture } from "./fixture";

test("native installations preserve separate authority, Source and CMS/runtime identities without freezing callers", async () => {
    const { source, installation } = await nativeStateFixture();
    const supplied = structuredClone(installation);
    const parsed = validateSourceInstallation(supplied, source);
    expect(parsed.authorityId).toBe("ulvia/primary-provider");
    expect(parsed.approval.source.sourceId).toBe("example/notes");
    expect(parsed.instanceId).not.toBe(parsed.runtimeInstanceId);
    expect(Object.isFrozen(parsed.configuration)).toBe(true);
    expect(Object.isFrozen(supplied.configuration)).toBe(false);
    expect(parseSourceInstallation(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
    const other = await nativeStateFixture("other/notes");
    expect(other.installation.id).toBe(parsed.id);
    expect(other.installation.approval.source.sourceId).not.toBe(parsed.approval.source.sourceId);
    expect(() => assertSourceScope(parsed, { instanceId: "cms:foreign", siteId: "default" })).toThrow(
        "another instance",
    );
    expect(() => assertSourceScope(parsed, { instanceId: parsed.instanceId, siteId: "foreign" })).toThrow(
        "another instance",
    );
    expect(() => assertSourceScope({} as never, {} as never)).toThrow();
});

test("strict native storage refuses predecessor aliases, missing fields, inline credentials and invalid dates", async () => {
    const { installation } = await nativeStateFixture();
    for (const field of Object.keys(installation)) {
        if (field === "gatewayCredentialRef") {
            continue;
        }
        const value = { ...installation };
        Reflect.deleteProperty(value, field);
        expect(() => parseSourceInstallation(value), field).toThrow();
    }
    for (const patch of [
        { providerId: "ulvia/primary-provider" },
        { providerTokenRef: installation.credentialRef },
        { format: "ulvia-provider/v1" },
        { credentialRef: "inline-secret" },
        { gatewayCredentialRef: installation.credentialRef },
        { endpoint: "https://notes.example.com/" },
        { createdAt: "2027-01-01T00:00:00Z" },
        { updatedAt: "2020-01-01T00:00:00Z" },
        { authorityId: "primary-provider" },
        { configuration: { text: "x".repeat(512 * 1024) } },
    ]) {
        expect(() => parseSourceInstallation({ ...installation, ...patch })).toThrow();
    }
});

test("installation validation requires admitted exact metadata, an executable connection and valid configuration", async () => {
    const { installation, source } = await nativeStateFixture();
    expect(() => validateSourceInstallation(installation, { ...source })).toThrow("verified admission");
    for (const pin of [
        { ...installation.approval.source, version: "1.0.1" },
        { ...installation.approval.source, digest: `sha256:${"0".repeat(64)}` },
        { ...installation.approval.source, sourceId: "other/notes" },
    ]) {
        expect(() =>
            validateSourceInstallation(
                { ...installation, approval: { ...installation.approval, source: pin } },
                source,
            ),
        ).toThrow("exact admitted Source");
    }
    expect(() => validateSourceInstallation({ ...installation, endpoint: "https://foreign.example" }, source)).toThrow(
        "endpoint",
    );
    expect(() => validateSourceInstallation({ ...installation, configuration: { extra: true } }, source)).toThrow();
    const { connection: _connection, ...descriptive } = source.release;
    const parent = await admitSourceRelease(descriptive, { get: async () => null });
    expect(() =>
        validateSourceInstallation(
            {
                ...installation,
                approval: {
                    ...installation.approval,
                    source: { ...installation.approval.source, digest: parent.digest },
                },
            },
            parent,
        ),
    ).toThrow("connection policy");
});

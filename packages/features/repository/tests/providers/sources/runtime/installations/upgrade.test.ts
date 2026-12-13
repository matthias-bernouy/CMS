import { expect, test } from "bun:test";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { emptyReader, sourceFixture } from "../../../../../../../platform/sources/tests/fixture";
import { installationFixture } from "./fixture";

test("reviewed pin update preserves a disabled installation and refuses changed authority or stale approval", async () => {
    const f = await installationFixture();
    await f.store.approve(f.command);
    const original = await f.store.setStatus(f.reference, 1, "disabled");
    const release = await admitSourceRelease({ ...(await sourceFixture()), version: "1.1.0" }, emptyReader);
    const get = f.catalogue.get;
    f.catalogue.get = async (id, version) =>
        id === release.release.sourceId && version === release.release.version ? release : get(id, version);
    const source = { ...f.report.source, version: release.release.version, digest: release.digest };
    const command = { ...f.command, candidate: { ...f.command.candidate, source }, report: { ...f.report, source } };
    const pin = f.report.source;
    const commit = async () => {};
    await expect(f.store.reapprove(f.reference, 2, command)).rejects.toThrow("REVIEWED_UPGRADE");
    await expect(f.store.upgrade({ ...f.reference, instanceId: "foreign" }, 2, pin, command, commit)).rejects.toThrow();
    await expect(f.store.upgrade(f.reference, 2, source, command, commit)).rejects.toThrow();
    await expect(
        f.store.upgrade(
            f.reference,
            2,
            pin,
            { ...command, candidate: { ...command.candidate, credentialRef: "${ANOTHER_KEY}" } },
            commit,
        ),
    ).rejects.toThrow("IDENTITY_CHANGED");
    await expect(
        f.store.upgrade(f.reference, 2, pin, command, async () => {
            throw new Error("lost lease");
        }),
    ).rejects.toThrow("lost lease");
    expect(await f.store.get(f.reference)).toEqual(original);
    const upgraded = await f.store.upgrade(f.reference, 2, pin, command, commit);
    expect(upgraded.installation).toEqual({
        ...original.installation,
        approval: { ...original.installation.approval, source },
    });
    expect(upgraded.observation?.report.source).toEqual(source);
    expect(upgraded.revision).toBe(3);
    await expect(f.store.upgrade(f.reference, 2, pin, command, commit)).rejects.toThrow("REVISION_CONFLICT");
    await f.store.setStatus(f.reference, 3, "revoked");
    await expect(f.store.upgrade(f.reference, 4, pin, command, commit)).rejects.toThrow("REVOCATION_IS_TERMINAL");
});

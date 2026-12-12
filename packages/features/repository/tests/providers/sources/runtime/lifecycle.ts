import { expect } from "bun:test";
import type { SourceInstallationStore } from "@bernouy/repository/sources/runtime";
import type { installationFixture } from "./fixture";

export async function installationLifecycle(
    store: SourceInstallationStore,
    f: Awaited<ReturnType<typeof installationFixture>>,
) {
    const first = await store.approve(f.command);
    expect(first.revision).toBe(1);
    expect(first.installation.status).toBe("enabled");
    expect(first.observation?.report).toEqual(f.report);
    expect(Object.isFrozen(first.installation.configuration)).toBe(true);
    await expect(store.approve(f.command)).rejects.toThrow("ALREADY_EXISTS");
    f.setClock("2026-12-12T00:00:01Z");
    const observed = await store.recordObservation(f.reference, 1, { ...f.report, status: "setup-required" });
    expect(observed.revision).toBe(2);
    expect(observed.authorityDigest).toBe(first.authorityDigest);
    const disabled = await store.setStatus(f.reference, 2, "disabled");
    expect(disabled.installation.status).toBe("disabled");
    expect(disabled.authorityDigest).not.toBe(first.authorityDigest);
    f.setClock("2026-12-12T00:00:02Z");
    const renewed = await store.reapprove(f.reference, 3, {
        ...f.command,
        candidate: { ...f.command.candidate, credentialRef: "${ROTATED_FORWARD_TOKEN}" },
    });
    expect(renewed.installation.status).toBe("disabled");
    expect(renewed.installation.createdAt).toBe(first.installation.createdAt);
    expect(renewed.observation?.report.status).toBe("ready");
    expect(renewed.authorityDigest).not.toBe(disabled.authorityDigest);
    const before = await store.get(f.reference);
    await expect(store.setStatus(f.reference, 3, "enabled")).rejects.toThrow("REVISION_CONFLICT");
    await expect(
        store.recordObservation(f.reference, 4, { ...f.report, instanceId: "another-runtime" }),
    ).rejects.toThrow();
    f.setClock("2026-12-12T00:00:01Z");
    await expect(store.setStatus(f.reference, 4, "enabled")).rejects.toThrow("CLOCK_PREDATES");
    expect(await store.get(f.reference)).toEqual(before);
    f.setClock("2026-12-12T00:00:03Z");
    const revoked = await store.setStatus(f.reference, 4, "revoked");
    await expect(store.setStatus(f.reference, 5, "enabled")).rejects.toThrow("REVOCATION_IS_TERMINAL");
    await expect(store.reapprove(f.reference, 5, f.command)).rejects.toThrow("REVOCATION_IS_TERMINAL");
    await expect(store.recordObservation(f.reference, 5, f.report)).rejects.toThrow("REVOCATION_IS_TERMINAL");
    expect(await store.get(f.reference)).toEqual(revoked);
}

import { expect, test } from "bun:test";
import { SourceInstallations } from "@bernouy/repository/sources/runtime";
import type { SourceApprovalCommand } from "@bernouy/repository/sources/runtime";
import { installationFixture } from "./fixture";

test("foreign instance/site operations refuse before record or Source access", async () => {
    const f = await installationFixture();
    let reads = 0;
    const store = new SourceInstallations(
        f.scope,
        {
            authorityState: async () => {
                reads++;
                return [];
            },
            get: async () => {
                reads++;
                return null;
            },
            insert: async () => {
                throw new Error("unexpected write");
            },
            replace: async () => {
                throw new Error("unexpected write");
            },
            page: async () => ({ items: [] }),
        },
        f.catalogue,
        f.clock,
    );
    for (const fields of [{ instanceId: "foreign-instance" }, { siteId: "foreign-site" }]) {
        const reference = { ...f.reference, ...fields };
        expect(() => store.get(reference)).toThrow("another instance or site");
        expect(() => store.authorityState([reference])).toThrow("another instance or site");
        await expect(
            store.approve({ ...f.command, candidate: { ...f.command.candidate, ...fields } }),
        ).rejects.toThrow();
        await expect(store.reapprove(reference, 1, f.command)).rejects.toThrow();
        await expect(store.setStatus(reference, 1, "disabled")).rejects.toThrow();
        await expect(store.recordObservation(reference, 1, f.report)).rejects.toThrow();
    }
    expect(reads).toBe(0);
    expect(f.reads).toEqual([]);
});

test("invalid preparations do not insert business state", async () => {
    const f = await installationFixture();
    const invalid: unknown[] = [
        { ...f.command, preparedAt: "2026-12-11T23:54:59Z" },
        { ...f.command, preparedAt: "2026-12-12T00:00:01Z" },
        { ...f.command, preparedAt: "2026-12-10T00:00:00Z" },
        { ...f.command, report: { ...f.report, build: { ...f.report.build, version: "2.0.0" } } },
        { ...f.command, report: { ...f.report, account: { ...f.report.account, id: "foreign-account" } } },
        { ...f.command, report: { ...f.report, source: { ...f.report.source, digest: `sha256:${"b".repeat(64)}` } } },
        { ...f.command, candidate: { ...f.command.candidate, endpoint: "https://evil.example.com" } },
        { ...f.command, candidate: { ...f.command.candidate, configuration: { extra: true } } },
        { ...f.command, candidate: { ...f.command.candidate, credentialRef: "plaintext-secret" } },
        {
            ...f.command,
            candidate: { ...f.command.candidate, source: { ...f.report.source, contractId: "example/notes" } },
        },
        { ...f.command, candidate: { ...f.command.candidate, accountId: undefined } },
        { ...f.command, unknown: true },
    ];
    for (const command of invalid) {
        await expect(f.store.approve(command as SourceApprovalCommand)).rejects.toThrow();
        expect(await f.store.get(f.reference)).toBeNull();
    }
    f.setAvailable(false);
    await expect(f.store.approve(f.command)).rejects.toThrow("RELEASE_UNAVAILABLE");
    expect((await f.store.page({ limit: 100 })).items).toEqual([]);
});

test("reapproval cannot change stable identities or silently upgrade the release", async () => {
    const f = await installationFixture();
    const original = await f.store.approve(f.command);
    const candidates = [
        ...["id", "authorityId", "accountId", "runtimeInstanceId"].map((field) => ({
            ...f.command.candidate,
            [field]: field === "authorityId" ? "example/foreign" : "foreign",
        })),
        { ...f.command.candidate, source: { ...f.report.source, digest: `sha256:${"b".repeat(64)}` } },
    ];
    for (const candidate of candidates) {
        await expect(f.store.reapprove(f.reference, 1, { ...f.command, candidate })).rejects.toThrow();
        expect(await f.store.get(f.reference)).toEqual(original);
    }
    f.setAvailable(false);
    await expect(f.store.reapprove(f.reference, 1, f.command)).rejects.toThrow("RELEASE_UNAVAILABLE");
    // Withdrawal prevents new approval, but does not stop observing an already approved running build.
    expect((await f.store.recordObservation(f.reference, 1, f.report)).revision).toBe(2);
});

test("async preparation and mutation capture caller inputs before yielding", async () => {
    const f = await installationFixture();
    const command = structuredClone(f.command);
    const preparing = f.store.approve(command);
    Object.assign(command.candidate, { credentialRef: "${REPLACED_BY_CALLER}" });
    Object.assign(command.report as object, { status: "unavailable" });
    const approved = await preparing;
    expect(approved.installation.credentialRef).toBe(f.command.candidate.credentialRef);
    expect(approved.observation?.report.status).toBe("ready");
    const reference = { ...f.reference };
    const report = structuredClone(f.report);
    const pending = f.store.recordObservation(reference, 1, report);
    reference.instanceId = "foreign-instance";
    Object.assign(report.account, { id: "foreign-account" });
    expect((await pending).revision).toBe(2);
    expect((await f.store.get(f.reference))?.observation?.report.account.id).toBe(f.report.account.id);
});

test("approval and reapproval fence a lost transition lease immediately before the write", async () => {
    const f = await installationFixture();
    const refuse = async () => {
        throw new Error("lease lost");
    };
    await expect(f.store.approve(f.command, refuse)).rejects.toThrow("lease lost");
    expect(await f.store.get(f.reference)).toBeNull();
    const before = await f.store.approve(f.command);
    await expect(f.store.reapprove(f.reference, before.revision, f.command, refuse)).rejects.toThrow("lease lost");
    expect(await f.store.get(f.reference)).toEqual(before);
});

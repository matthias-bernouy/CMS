import { expect, test } from "bun:test";
import { administrationFixture } from "./fixture";
import { grants } from "../selections/fixture";

test("native administration reads exact scoped metadata without credential references or private configuration", async () => {
    const f = await administrationFixture();
    const page = await f.administration.list(f.context, { limit: 1 });
    expect(page.items).toHaveLength(1);
    const row = page.items[0]!;
    expect(row).toMatchObject({ ...f.report.source, installationId: f.installation.id, status: "enabled" });
    expect(row).not.toHaveProperty("credentialRef");
    expect(row).not.toHaveProperty("gatewayCredentialRef");
    expect(row).not.toHaveProperty("configuration");
    expect(
        await f.administration.get(f.context, { sourceId: row.sourceId, installationId: row.installationId }),
    ).toEqual({ found: true, installation: row });
    expect(await f.administration.selections(f.context)).toEqual({ revision: 1, selections: f.selected, grants });
    await expect(f.administration.list({ ...f.context, instanceId: "foreign" }, { limit: 1 })).rejects.toHaveProperty(
        "code",
        "FORBIDDEN",
    );
});
test("native status uses atomic revision CAS, refuses terminal reactivation, and does not rewrite selection review", async () => {
    const f = await administrationFixture();
    const target = { sourceId: f.report.source.sourceId, installationId: f.installation.id };
    const disabled = await f.administration.status(f.context, { ...target, expectedRevision: 1, status: "disabled" });
    expect(disabled).toMatchObject({ revision: 2, status: "disabled" });
    expect((await f.selectionStore.get(f.scope))?.revision).toBe(1);
    await expect(
        f.administration.status(f.context, { ...target, expectedRevision: 1, status: "enabled" }),
    ).rejects.toHaveProperty("code", "REVISION_CONFLICT");
    expect(
        await f.administration.status(f.context, { ...target, expectedRevision: 2, status: "revoked" }),
    ).toMatchObject({ revision: 3, status: "revoked" });
    await expect(
        f.administration.status(f.context, { ...target, expectedRevision: 3, status: "enabled" }),
    ).rejects.toHaveProperty("code", "INVALID_STATE");
});
test("administrator revocation during store preparation refuses before the status CAS and selection commit", async () => {
    const f = await administrationFixture();
    f.reset();
    f.revokeOnCall(3);
    await expect(
        f.administration.status(f.context, {
            sourceId: f.report.source.sourceId,
            installationId: f.installation.id,
            expectedRevision: 1,
            status: "disabled",
        }),
    ).rejects.toHaveProperty("code", "FORBIDDEN");
    expect((await f.store.get(f.reference))?.revision).toBe(1);
    const other = await administrationFixture();
    other.revokeOnCall(3);
    await expect(
        other.administration.replace(other.context, { expectedRevision: 1, selections: other.selected, grants }),
    ).rejects.toHaveProperty("code", "FORBIDDEN");
    expect((await other.selectionStore.get(other.scope))?.revision).toBe(1);
});
test("core Sources cannot be disabled, redirected, unselected or deprived of management permissions", async () => {
    const f = await administrationFixture(true);
    await expect(
        f.administration.status(f.context, {
            sourceId: f.report.source.sourceId,
            installationId: f.installation.id,
            expectedRevision: 1,
            status: "disabled",
        }),
    ).rejects.toHaveProperty("code", "FORBIDDEN");
    for (const selections of [[], f.selected.map((pin) => ({ ...pin, installationId: "another" }))]) {
        await expect(
            f.administration.replace(f.context, { expectedRevision: 1, selections, grants }),
        ).rejects.toHaveProperty("code", "FORBIDDEN");
    }
    await expect(
        f.administration.replace(f.context, {
            expectedRevision: 1,
            selections: f.selected,
            grants: {
                default: "allow-selected",
                denied: [{ sourceId: f.report.source.sourceId, capabilityId: "notes.available" }],
            },
        }),
    ).rejects.toHaveProperty("code", "FORBIDDEN");
    expect((await f.selectionStore.get(f.scope))?.revision).toBe(1);
    expect((await f.store.get(f.reference))?.revision).toBe(1);
});
test("selection requests are captured before authority IO; foreign coordinates and unsafe cursors cannot select another realm", async () => {
    const f = await administrationFixture();
    const selected = structuredClone(f.selected);
    const pending = f.administration.replace(f.context, { expectedRevision: 1, selections: selected, grants });
    selected.length = 0;
    expect(await pending).toMatchObject({ revision: 2, selections: f.selected });
    await expect(f.administration.list(f.context, { limit: 101 })).rejects.toHaveProperty("code", "INVALID_INPUT");
    await expect(
        f.administration.get(f.context, {
            sourceId: f.report.source.sourceId,
            installationId: f.installation.id,
            instanceId: "foreign",
        } as never),
    ).rejects.toHaveProperty("code", "INVALID_INPUT");
    expect((await f.selectionStore.get(f.scope))?.revision).toBe(2);
});

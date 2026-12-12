import { expect, test } from "bun:test";
import { InMemorySourceInstallationStore } from "@bernouy/repository/sources/runtime";
import { installationFixture } from "./fixture";
import { installationLifecycle } from "./lifecycle";

test("native memory lifecycle preserves authority across observations and makes revocation terminal", async () => {
    const f = await installationFixture();
    await installationLifecycle(f.store, f);
    const restarted = new InMemorySourceInstallationStore(f.scope, f.catalogue, f.clock, f.records);
    expect(await restarted.get(f.reference)).toEqual(await f.store.get(f.reference));
});

test("revision races admit one approval and one mutation", async () => {
    const f = await installationFixture();
    const approvals = await Promise.allSettled([f.store.approve(f.command), f.store.approve(f.command)]);
    expect(approvals.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const edits = await Promise.allSettled([
        f.store.setStatus(f.reference, 1, "disabled"),
        f.store.setStatus(f.reference, 1, "revoked"),
    ]);
    expect(edits.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await f.store.get(f.reference))?.revision).toBe(2);
});

test("retained installation IDs are keyed by concrete Source and tenant", async () => {
    const f = await installationFixture();
    const other = await installationFixture("example/other");
    f.sources.set("example/other", other.source);
    await f.store.approve(f.command);
    await f.store.approve(other.command);
    const foreign = new InMemorySourceInstallationStore(
        { ...f.scope, instanceId: "foreign-instance" },
        f.catalogue,
        f.clock,
        f.records,
    );
    await foreign.approve({ ...f.command, candidate: { ...f.command.candidate, instanceId: "foreign-instance" } });
    expect((await f.store.page({ limit: 100 })).items).toHaveLength(2);
    expect((await foreign.page({ limit: 100 })).items).toHaveLength(1);
    expect((await f.store.get(other.reference))?.installation.approval.source.sourceId).toBe("example/other");
});

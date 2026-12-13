import { expect, test } from "bun:test";
import { fixture, identity, signal } from "./fixture";
import { workspaceKey } from "../../src/exports/workspaces";
import { parseWorkspaceRecord } from "../../src/workspaces/records";
test("sequenced execution passes 4096 operations, retains a bounded window and never replays retired sequences", async () => {
    const f = await fixture(),
        id = identity(),
        first = crypto.randomUUID();
    await f.controller.create(id, signal());
    await f.controller.execute(id, 1, first, "first", async () => null, signal(), undefined, 1);
    let latest = "";
    for (let sequence = 2; sequence <= 4100; sequence++) {
        latest = crypto.randomUUID();
        await f.controller.execute(id, 1, latest, `value-${sequence}`, async () => null, signal(), undefined, sequence);
    }
    expect(f.calls.executes).toBe(4100);
    expect(f.calls.opens).toBe(1);
    const record = f.stored.get(workspaceKey(id))!;
    expect(record.executions.length).toBeLessThanOrEqual(64);
    expect(f.controller.sequence(id).nextSequence).toBe(4101);
    parseWorkspaceRecord(record);
    await expect(f.controller.execute(id, 1, first, "first", async () => null, signal(), undefined, 1)).rejects.toThrow(
        "RESULT_EXPIRED",
    );
    await expect(
        f.controller.execute(id, 1, crypto.randomUUID(), "gap", async () => null, signal(), undefined, 4102),
    ).rejects.toThrow("STALE_TARGET");
    expect(
        await f.controller.execute(id, 1, latest, "value-4100", async () => null, signal(), undefined, 4100),
    ).toEqual({ output: "value-4100", error: null });
    await expect(
        f.controller.execute(id, 1, crypto.randomUUID(), "unsequenced", async () => null, signal()),
    ).rejects.toThrow("INVALID_INPUT");
    expect(f.calls.executes).toBe(4100);
    expect(() => f.controller.sequence({ ...id, owner: "foreign" })).toThrow("NOT_FOUND");
    const malformed = structuredClone(record) as unknown as Record<string, unknown>;
    delete malformed.lastSequence;
    expect(() => parseWorkspaceRecord(malformed)).toThrow();
});
test("opting into sequences preserves unknown receipts from earlier unsequenced work", async () => {
    const f = await fixture(),
        id = identity(),
        unknown = crypto.randomUUID();
    await f.controller.create(id, signal());
    f.fail.execute = true;
    await expect(f.controller.execute(id, 1, unknown, "uncertain", async () => null, signal())).rejects.toThrow();
    f.fail.execute = false;
    const failed = f.controller.get(id);
    await f.controller.recover(id, 1, failed.revision, true, signal());
    await f.controller.execute(id, 2, crypto.randomUUID(), "new work", async () => null, signal(), undefined, 1);
    expect(
        f.stored.get(workspaceKey(id))?.executions.some((item) => item.id === unknown && item.state === "uncertain"),
    ).toBe(true);
    await expect(
        f.controller.execute(id, 2, unknown, "uncertain", async () => null, signal(), undefined, 1),
    ).rejects.toThrow("STALE_TARGET");
    expect(f.calls.executes).toBe(2);
});

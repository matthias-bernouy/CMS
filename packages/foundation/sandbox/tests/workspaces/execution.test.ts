import { expect, test } from "bun:test";
import { WorkspaceController } from "../../src/exports/workspaces";
import { fixture, identity, signal } from "./fixture";
const bridge = async () => ({ value: 42 });
test("explicit cold recovery checks acknowledgement and revision, fences old authority and retains uncertainty tombstones", async () => {
    const f = await fixture(),
        id = identity(),
        executionId = crypto.randomUUID();
    await f.controller.create(id, signal());
    f.fail.execute = true;
    await expect(f.controller.execute(id, 1, executionId, "mutate", bridge, signal())).rejects.toThrow();
    const failed = f.controller.get(id),
        before = f.calls.opens;
    await expect(f.controller.recover(id, 1, failed.revision, false, signal())).rejects.toThrow("INVALID_INPUT");
    await expect(f.controller.recover(id, 1, failed.revision + 1, true, signal())).rejects.toThrow("STALE_TARGET");
    expect(f.calls.opens).toBe(before);
    f.fail.execute = false;
    const recovered = await f.controller.recover(id, 1, failed.revision, true, signal());
    expect(recovered.incarnation).toBe(2);
    expect(recovered.state).toBe("active");
    await expect(f.controller.execute(id, 1, crypto.randomUUID(), "mutate", bridge, signal())).rejects.toThrow(
        "STALE_TARGET",
    );
    await expect(f.controller.execute(id, 2, executionId, "mutate", bridge, signal())).rejects.toThrow(
        "RECOVERY_REQUIRED",
    );
    expect(f.calls.executes).toBe(1);
});
test("durable receipts reject altered input and never replay a completed or uncertain execution", async () => {
    const f = await fixture(),
        id = identity(),
        executionId = crypto.randomUUID();
    await f.controller.create(id, signal());
    expect(await f.controller.execute(id, 1, executionId, "bridge", bridge, signal())).toEqual({
        output: '{"value":42}',
        error: null,
    });
    expect(await f.controller.execute(id, 1, executionId, "bridge", bridge, signal())).toEqual({
        output: '{"value":42}',
        error: null,
    });
    expect(f.calls.executes).toBe(1);
    await expect(f.controller.execute(id, 1, executionId, "changed", bridge, signal())).rejects.toThrow("STALE_TARGET");
    f.fail.execute = true;
    await expect(f.controller.execute(id, 1, crypto.randomUUID(), "mutate", bridge, signal())).rejects.toThrow(
        "Lost worker",
    );
    expect(f.controller.get(id).state).toBe("failed");
    const reopened = await WorkspaceController.open(f.options);
    await expect(reopened.execute(id, 1, executionId, "bridge", bridge, signal())).rejects.toThrow("RECOVERY_REQUIRED");
    expect(f.calls.executes).toBe(2);
});
test("expired output retains an execution tombstone and cannot trigger another dispatch", async () => {
    const f = await fixture(),
        id = identity(),
        old = crypto.randomUUID();
    await f.controller.create(id, signal());
    await f.controller.execute(id, 1, old, "first", bridge, signal());
    await f.controller.execute(id, 1, crypto.randomUUID(), "second", bridge, signal());
    await expect(f.controller.execute(id, 1, old, "first", bridge, signal())).rejects.toThrow("RESULT_EXPIRED");
    expect(f.calls.executes).toBe(2);
});
test("settlement revokes old bridge closures and bounds retained output", async () => {
    const f = await fixture(),
        id = identity();
    let retained = bridge;
    f.options.driver.execute = async (_record, _id, _code, supplied) => {
        retained = supplied as typeof bridge;
        return "a".repeat(70000);
    };
    await f.controller.create(id, signal());
    const result = await f.controller.execute(id, 1, crypto.randomUUID(), "read", bridge, signal());
    expect(Buffer.byteLength(result.output)).toBeLessThanOrEqual(65536);
    expect(result.output).toContain("truncated");
    await expect(retained()).rejects.toThrow("STALE_TARGET");
});

test("durable admission precedes authorization and a refused execution can never be replayed", async () => {
    const f = await fixture(),
        id = identity(),
        executionId = crypto.randomUUID();
    await f.controller.create(id, signal());
    let authorizations = 0;
    await expect(
        f.controller.execute(id, 1, executionId, "mutate", bridge, signal(), async () => {
            authorizations++;
            expect([...f.stored.values()][0]!.executions.at(-1)?.state).toBe("running");
            throw new Error("Authority revoked");
        }),
    ).rejects.toThrow("Authority revoked");
    expect(authorizations).toBe(1);
    expect(f.calls.executes).toBe(0);
    expect(f.controller.get(id).state).toBe("active");
    await expect(f.controller.execute(id, 1, executionId, "mutate", bridge, signal())).rejects.toThrow("INVALID_INPUT");
    expect(f.calls.executes).toBe(0);
});
test("metadata failure stops every live machine and refuses further observation or dispatch until restart", async () => {
    const f = await fixture(),
        a = identity(),
        b = identity("instance-b/provider-a");
    await f.controller.create(a, signal());
    await f.controller.create(b, signal());
    f.fail.persist = true;
    let authorized = false;
    await expect(
        f.controller.execute(a, 1, crypto.randomUUID(), "mutate", bridge, signal(), async () => {
            authorized = true;
        }),
    ).rejects.toThrow("Metadata fsync failed");
    expect(authorized).toBe(false);
    expect(f.calls.executes).toBe(0);
    expect(f.live.size).toBe(0);
    expect(f.controller.status().ready).toBe(false);
    expect(() => f.controller.get(a)).toThrow("RECOVERY_REQUIRED");
    await expect(f.controller.resume(b, 1, signal())).rejects.toThrow("RECOVERY_REQUIRED");
    f.fail.persist = false;
    const reopened = await WorkspaceController.open(f.options);
    expect(reopened.get(a).state).toBe("failed");
    expect(reopened.get(b).state).toBe("failed");
});

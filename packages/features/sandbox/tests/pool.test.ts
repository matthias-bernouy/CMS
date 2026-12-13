import { expect, test } from "bun:test";
import { poolFixture } from "./pool.fixture";
const signal = () => AbortSignal.timeout(10000);
test("quota refusal fences delayed create/resume before releasing reservations", async () => {
    const f = poolFixture(),
        id = crypto.randomUUID(),
        original = f.options.accounting.holdCompute;
    f.options.accounting.holdCompute = async () => {
        throw new Error("Compute quota refused");
    };
    await expect(f.pool.create("owner", id, signal())).rejects.toThrow("Compute quota refused");
    expect(f.effects).toHaveLength(0);
    expect(f.charges.size).toBe(0);
    expect(f.state()!.entries[0]!.view?.state).toBe("deleted");
    f.options.accounting.holdCompute = original;
    const savedId = crypto.randomUUID();
    await f.pool.create("owner", savedId, signal());
    await f.pool.suspend("owner", { workspaceId: savedId, expectedIncarnation: 1 }, signal());
    f.options.accounting.holdCompute = async () => {
        throw new Error("Compute quota refused");
    };
    await expect(f.pool.resume("owner", { workspaceId: savedId, expectedIncarnation: 1 }, signal())).rejects.toThrow(
        "Compute quota refused",
    );
    const saved = await f.pool.get("owner", savedId, signal());
    expect(saved.state).toBe("suspended");
    expect(saved.incarnation).toBe(2);
    expect(f.state()!.entries.find((e) => e.id === savedId)!.compute).toBeNull();
    await f.pool.remove(
        "owner",
        { workspaceId: savedId, expectedIncarnation: 2, expectedRevision: saved.revision },
        signal(),
    );
    expect(f.charges.size).toBe(0);
});
test("instance admission spans owners and concurrent controllers; saved slots survive recreation", async () => {
    const f = poolFixture(),
        a = crypto.randomUUID(),
        b = crypto.randomUUID();
    const results = await Promise.allSettled([
        f.pool.create("installation-a", a, signal()),
        f.second.create("installation-b", b, signal()),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(f.effects).toHaveLength(1);
    const first = f.state()!.entries[0]!,
        owner = first.owner,
        id = first.id,
        other = id === a ? b : a;
    const saved = await f.pool.suspend(owner, { workspaceId: id, expectedIncarnation: 1 }, signal());
    expect(saved.state).toBe("suspended");
    expect([...f.charges].filter((c) => c.startsWith("compute"))).toHaveLength(0);
    await f.second.create("another-provider", other, signal());
    await expect(f.pool.create("installation-c", crypto.randomUUID(), signal())).rejects.toMatchObject({
        code: "QUOTA_EXCEEDED",
    });
    await expect(f.pool.resume(owner, { workspaceId: id, expectedIncarnation: 1 }, signal())).rejects.toMatchObject({
        code: "QUOTA_EXCEEDED",
    });
    expect(f.state()!.entries).toHaveLength(2);
});
test("foreign metadata, execution and deletion refuse without worker effects", async () => {
    const f = poolFixture(),
        id = crypto.randomUUID();
    const view = await f.pool.create("instance-a/provider-a", id, signal()),
        before = f.effects.length;
    await expect(f.pool.get("instance-b/provider-a", id, signal())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
        f.pool.execute(
            "instance-a/provider-b",
            { workspaceId: id, expectedIncarnation: 1, executionId: crypto.randomUUID(), code: "1" },
            signal(),
            async () => {},
        ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
        f.pool.remove(
            "instance-a/provider-b",
            { workspaceId: id, expectedIncarnation: 1, expectedRevision: view.revision },
            signal(),
        ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await f.pool.list("instance-b/provider-a", null, 20, signal())).items).toHaveLength(0);
    expect(f.effects.length).toBe(before);
});
test("unreachable worker and pre-dispatch suspended observation never release a resume reservation", async () => {
    const f = poolFixture(),
        id = crypto.randomUUID();
    await f.pool.create("owner", id, signal());
    await f.pool.suspend("owner", { workspaceId: id, expectedIncarnation: 1 }, signal());
    f.resumeAcknowledged(false);
    f.fenceAvailable(false);
    await expect(f.pool.resume("owner", { workspaceId: id, expectedIncarnation: 1 }, signal())).rejects.toThrow();
    await f.pool.get("owner", id, signal());
    expect(f.state()!.entries[0]!.compute).not.toBeNull();
    expect(f.state()!.entries[0]!.operation?.kind).toBe("resume");
    f.reachable(false);
    await expect(f.second.create("other", crypto.randomUUID(), signal())).rejects.toMatchObject({
        code: "QUOTA_EXCEEDED",
    });
    expect(f.state()!.entries).toHaveLength(1);
    expect(f.effects).toHaveLength(1);
});
test("deletion checks current revision; tombstone prevents old UUID from being placed again", async () => {
    const f = poolFixture(),
        id = crypto.randomUUID();
    const v = await f.pool.create("owner", id, signal());
    await expect(
        f.pool.remove("owner", { workspaceId: id, expectedIncarnation: 1, expectedRevision: v.revision + 1 }, signal()),
    ).rejects.toMatchObject({ code: "STALE_TARGET" });
    const deleted = await f.pool.remove(
        "owner",
        { workspaceId: id, expectedIncarnation: 1, expectedRevision: v.revision },
        signal(),
    );
    expect(deleted.state).toBe("deleted");
    expect(f.charges.size).toBe(0);
    expect((await f.second.create("owner", id, signal())).state).toBe("deleted");
    expect(f.effects).toHaveLength(1);
});
test("missing and disabled cluster policy never boot a worker", async () => {
    const f = poolFixture();
    f.setState(null);
    await expect(f.pool.create("owner", crypto.randomUUID(), signal())).rejects.toMatchObject({
        code: "CORE_UNAVAILABLE",
    });
    f.setState({
        format: "workspace-pool/v1",
        revision: 1,
        enabled: false,
        maximumWorkspaces: 2,
        maximumActive: 1,
        entries: [],
    });
    await expect(f.pool.create("owner", crypto.randomUUID(), signal())).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.effects).toHaveLength(0);
});

test.each(["releaseCompute", "releasePersistent"] as const)(
    "retries %s for a deleted workspace after accounting interruption",
    async (key) => {
        const f = poolFixture(),
            id = crypto.randomUUID();
        const view = await f.pool.create("owner", id, signal());
        const release = f.options.accounting[key];
        f.options.accounting[key] = async () => {
            throw new Error("Offline");
        };
        await expect(
            f.pool.remove(
                "owner",
                { workspaceId: id, expectedIncarnation: 1, expectedRevision: view.revision },
                signal(),
            ),
        ).rejects.toThrow("Offline");
        f.options.accounting[key] = release;
        await f.second.reconcile(signal());
        expect(f.charges.size).toBe(0);
        expect((await f.second.create("owner", crypto.randomUUID(), signal())).state).toBe("active");
    },
);
test("ten thousand workspace lifecycles free inventory and retain immutable owner fences", async () => {
    const f = poolFixture(),
        s = new AbortController().signal;
    const first = crypto.randomUUID();
    for (let i = 0; i < 10000; i++) {
        const id = i === 0 ? first : crypto.randomUUID();
        const view = await f.pool.create("owner", id, s);
        await f.pool.remove("owner", { workspaceId: id, expectedIncarnation: 1, expectedRevision: view.revision }, s);
    }
    expect(f.state()!.entries.length).toBeLessThan(3);
    expect(f.charges.size).toBe(0);
    expect((await f.second.create("owner", first, s)).state).toBe("deleted");
    await expect(f.second.get("foreign", first, s)).rejects.toMatchObject({ code: "NOT_FOUND" });
}, 60000);

import { expect, test } from "bun:test";
import { domainFixture, document } from "./support/domain";
test("deleting a preparing trigger cancels its uncreated subscription before acknowledging", async () => {
    const f = domainFixture();
    await f.definitions.create("workflow", JSON.stringify(document), "{}");
    await f.definitions.publish("workflow", 1);
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const waiting = new Promise<void>((resolve) => {
        release = resolve;
    });
    let cancelled = false;
    f.services.domainSubscriptions.ensure = async () => {
        entered();
        await waiting;
        if (cancelled) {
            throw new Error("Subscription ID was cancelled");
        }
        return { revision: 1 };
    };
    f.services.domainSubscriptions.remove = async () => {
        cancelled = true;
    };
    const creating = f.triggers.create("trigger", "workflow", 1, "admin");
    await started;
    await f.triggers.remove("trigger", (await f.store.trigger("trigger"))!.revision);
    expect((await f.store.trigger("trigger"))!.state).toBe("deleted");
    release();
    await expect(creating).rejects.toThrow("Subscription ID was cancelled");
    expect((await f.store.trigger("trigger"))!.state).toBe("deleted");
});

async function activeTrigger() {
    const f = domainFixture();
    await f.definitions.create("workflow", JSON.stringify(document), "{}");
    await f.definitions.publish("workflow", 1);
    const trigger = await f.triggers.create("trigger", "workflow", 1, "admin");
    return { ...f, trigger };
}

test("deletion succeeds when recovery finishes the same intent after the subscription disappears", async () => {
    const f = await activeTrigger();
    const { id, revision } = f.trigger;
    const remove = f.services.domainSubscriptions.remove;
    f.services.domainSubscriptions.remove = async (subscriptionId) => {
        await remove(subscriptionId);
        // Recovery observes an already absent subscription before the original request resumes.
        f.services.domainSubscriptions.remove = async () => {};
        const [pending] = await f.store.pendingTriggers(1);
        expect(pending?.state).toBe("deleting");
        await f.triggers.settle(pending!);
    };
    const reads = f.store.reads;
    await f.triggers.remove(id, revision);
    expect(f.store.reads - reads).toBe(2);
    expect(await f.store.trigger(id)).toEqual({ ...f.trigger, revision: revision + 2, state: "deleted" });
    expect(await f.store.pendingTriggers(1)).toEqual([]);
    await expect(f.triggers.remove(id, revision)).rejects.toHaveProperty("code", "REVISION_CONFLICT");
    expect(f.removed).toEqual([id]);
});

test("a competing deletion with different subscription metadata still conflicts", async () => {
    const f = await activeTrigger();
    const { id, revision, subscriptionRevision } = f.trigger;
    const other = {
        ...f.trigger,
        state: "deleted" as const,
        revision: revision + 2,
        subscriptionRevision: subscriptionRevision + 1,
    };
    f.services.domainSubscriptions.remove = async () => {
        expect(await f.store.updateTrigger(other, revision + 1)).toBe(true);
    };
    await expect(f.triggers.remove(id, revision)).rejects.toHaveProperty("code", "REVISION_CONFLICT");
    expect(await f.store.trigger(id)).toEqual(other);
});

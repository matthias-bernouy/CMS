import { expect, test } from "bun:test";
import { refreshMountedSources } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/host/observation";

test("a slow local report does not block later renewals and the batch drains failures", async () => {
    const blocked = Promise.withResolvers<void>();
    const started: number[] = [];
    const entries = Array.from({ length: 18 }, (_, index) => index);
    let running = 0;
    let peak = 0;
    const batch = refreshMountedSources(
        entries.values(),
        () => true,
        async (id) => {
            started.push(id);
            peak = Math.max(peak, ++running);
            try {
                if (id === 0) {
                    await blocked.promise;
                } else {
                    await Promise.resolve();
                }
                if (id === 1) {
                    throw new Error("Report unavailable");
                }
            } finally {
                running--;
            }
        },
    );
    try {
        await Bun.sleep(0);
        expect(started).toEqual(entries);
        expect(peak).toBe(4);
        expect(running).toBe(1);
    } finally {
        blocked.resolve();
        await expect(batch).rejects.toBeInstanceOf(AggregateError);
    }
    expect(running).toBe(0);
});

test("closing the host drains active observations without starting queued reports", async () => {
    let open = true;
    const pending = Promise.withResolvers<void>();
    const started: number[] = [];
    const batch = refreshMountedSources(
        [1, 2, 3, 4, 5].values(),
        () => open,
        async (id) => {
            started.push(id);
            await pending.promise;
        },
    );
    open = false;
    pending.resolve();
    await batch;
    expect(started).toEqual([1, 2, 3, 4]);
});

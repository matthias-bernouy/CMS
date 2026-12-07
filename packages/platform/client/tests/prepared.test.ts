import { expect, test } from "bun:test";
import { PreparedDescriptions } from "../src/core/prepared";
import type { CapabilitySummary } from "../src/interfaces/client";
const value = (id: string) => ({ id, definitionJson: id }) as CapabilitySummary;
const options = { entries: 2, bytes: 1024, pending: 1, ttlMs: 10, now: () => 0 };
test("prepared plans are coalesced, expire, evict by recency and never retain failed loads", async () => {
    let now = 0;
    let loads = 0;
    const cache = new PreparedDescriptions({ ...options, now: () => now });
    const load = (id: string) => async () => {
        loads++;
        return value(id);
    };
    await Promise.all([cache.get("a", load("a")), cache.get("a", load("a"))]);
    expect(loads).toBe(1);
    await cache.get("b", load("b"));
    await cache.get("a", load("a"));
    await cache.get("c", load("c"));
    await cache.get("b", load("b"));
    expect(loads).toBe(4);
    now = 11;
    await cache.get("b", load("b"));
    expect(loads).toBe(5);
    await expect(
        cache.get("failure", async () => {
            throw new Error("failed");
        }),
    ).rejects.toThrow();
    await cache.get("failure", load("recovered"));
    expect(loads).toBe(6);
});
test("byte and pending limits remain bounded across clear and oversized plans", async () => {
    const cache = new PreparedDescriptions({ ...options, bytes: 60 });
    let loads = 0;
    await cache.get("big", async () => {
        loads++;
        return value("x".repeat(100));
    });
    await cache.get("big", async () => {
        loads++;
        return value("x".repeat(100));
    });
    expect(loads).toBe(2);
    let complete!: (value: CapabilitySummary) => void;
    const pending = cache.get(
        "pending",
        () =>
            new Promise((resolve) => {
                complete = resolve;
            }),
    );
    await Promise.resolve();
    cache.clear();
    await expect(cache.get("other", async () => value("other"))).rejects.toMatchObject({ code: "metadata_busy" });
    complete(value("old"));
    await pending;
    expect((await cache.get("pending", async () => value("fresh"))).id).toBe("fresh");
});

test("persistent plans keep their original expiry and failed cache I/O cannot change a call outcome", async () => {
    let now = 0;
    let loads = 0;
    let stored: { value: CapabilitySummary; expires: number } | undefined;
    const store = {
        read: () => stored,
        write: (_key: string, entry: NonNullable<typeof stored>) => {
            stored = entry;
        },
        clear: () => {
            stored = undefined;
        },
    };
    const limits = { ...options, now: () => now };
    await new PreparedDescriptions(limits, store).get("a", async () => {
        loads++;
        return value("a");
    });
    now = 5;
    await new PreparedDescriptions(limits, store).get("a", async () => {
        loads++;
        return value("a");
    });
    expect(loads).toBe(1);
    expect(stored?.expires).toBe(10);
    now = 11;
    await new PreparedDescriptions(limits, store).get("a", async () => {
        loads++;
        return value("a");
    });
    expect(loads).toBe(2);
    const broken = new PreparedDescriptions(limits, {
        read: () => {
            throw new Error("I/O");
        },
        write: () => {
            throw new Error("I/O");
        },
        clear: () => {
            throw new Error("I/O");
        },
    });
    expect((await broken.get("a", async () => value("fresh"))).id).toBe("fresh");
    expect(() => broken.clear()).not.toThrow();
});

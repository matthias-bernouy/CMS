import { expect, test } from "bun:test";
import { PreparedDescriptions } from "../../src/core/prepared";
import type { CapabilitySummary } from "../../src/interfaces/client";

test("the last cancelled subscriber aborts shared discovery, retains its pending slot until settled, and never caches the result", async () => {
    const limits = { entries: 2, bytes: 8192, pending: 1, ttlMs: 1000, now: () => 0 };
    let writes = 0,
        loads = 0;
    const cache = new PreparedDescriptions(limits, {
        read: () => undefined,
        write: () => {
            writes += 1;
        },
        clear: () => {},
    });
    const started = Promise.withResolvers<AbortSignal>(),
        release = Promise.withResolvers<CapabilitySummary>();
    const load = async (signal: AbortSignal) => {
        loads += 1;
        started.resolve(signal);
        return release.promise;
    };
    const a = new AbortController(),
        b = new AbortController();
    const first = cache.get("same", load, a.signal).catch((error) => error);
    const second = cache.get("same", load, b.signal).catch((error) => error);
    const signal = await started.promise;
    a.abort(new Error("first cancelled"));
    expect(await first).toBe(a.signal.reason);
    expect(signal.aborted).toBe(false);
    b.abort(new Error("last cancelled"));
    expect(await second).toBe(b.signal.reason);
    expect(signal.aborted).toBe(true);
    await expect(cache.get("other", load)).rejects.toMatchObject({ code: "metadata_busy" });
    release.resolve({ id: "abandoned", definitionJson: "{}" } as CapabilitySummary);
    await Bun.sleep(0);
    expect(writes).toBe(0);
    const value = await cache.get("same", async () => {
        loads += 1;
        return { id: "fresh", definitionJson: "{}" } as CapabilitySummary;
    });
    expect(value.id).toBe("fresh");
    expect({ loads, writes }).toEqual({ loads: 2, writes: 1 });
});

import { expect, test } from "bun:test";
import { UlviaClient } from "@bernouy/ulvia-client";
import { cancellationFixture } from "./fixture";

test("already-cancelled call resolves neither credentials nor metadata", async () => {
    let credentials = 0,
        requests = 0;
    const client = new UlviaClient({
        origin: "https://site.test",
        token: () => {
            credentials += 1;
            return `pat_${"a".repeat(43)}`;
        },
        fetch: async () => {
            requests += 1;
            return Response.json({ items: [] });
        },
    });
    const reason = new Error("cancelled");
    await expect(client.call("example/content", "read", {}, { signal: AbortSignal.abort(reason) })).rejects.toBe(
        reason,
    );
    expect({ credentials, requests }).toEqual({ credentials: 0, requests: 0 });
});

test("cancelling a cold call stops its metadata transport and never invokes the capability", async () => {
    const f = cancellationFixture();
    const abort = new AbortController(),
        reason = new Error("cancelled");
    const call = f.client.call("example/content", "read", {}, { signal: abort.signal });
    const result = call.catch((error) => error);
    try {
        await f.started;
        abort.abort(reason);
        const first = await Promise.race([result, new Promise((resolve) => setTimeout(() => resolve("late"), 100))]);
        expect(first).toBe(reason);
        expect(f.signal()?.aborted).toBe(true);
        expect(f.counts()).toEqual({ metadata: 1, invocations: 0 });
    } finally {
        f.release();
        await result;
    }
});

test("cancelling one shared discovery leaves the other caller and its cached plan usable", async () => {
    const f = cancellationFixture();
    const abort = new AbortController(),
        reason = new Error("cancelled");
    const cancelled = f.client.call("example/content", "read", {}, { signal: abort.signal }).catch((error) => error);
    const surviving = f.client.call("example/content", "read");
    try {
        await f.started;
        await Bun.sleep(0);
        abort.abort(reason);
        expect(await Promise.race([cancelled, new Promise((resolve) => setTimeout(() => resolve("late"), 100))])).toBe(
            reason,
        );
        expect(f.signal()?.aborted).toBe(false);
        f.release();
        expect(await surviving).toEqual({ ok: true });
        expect(await f.client.call("example/content", "read")).toEqual({ ok: true });
        expect(f.counts()).toEqual({ metadata: 1, invocations: 2 });
    } finally {
        f.release();
        await Promise.allSettled([cancelled, surviving]);
    }
});

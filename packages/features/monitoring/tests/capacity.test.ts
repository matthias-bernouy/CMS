import { expect, test } from "bun:test";
import { MetricsWindow } from "../src/core/MetricsWindow";
import { batch, now, query, processSample } from "./fixture";

test("512 emitters across 256 sources and 32 Edge processes sustain a full hour", () => {
    let time = now;
    const metrics = new MetricsWindow(() => time);
    for (let round = 0; round < 180; round++) {
        time = now + round * 20000;
        for (let emitter = 0; emitter < 512; emitter++) {
            metrics.append(`source-${emitter % 256}`, {
                ...batch(0),
                minute: new Date(Math.floor(time / 60000) * 60000).toISOString(),
                process: {
                    ...processSample,
                    nodeId: `00000000-0000-4000-8000-${String(emitter % 32).padStart(12, "0")}`,
                    sampledAt: new Date(time).toISOString(),
                },
            });
        }
    }
    const to = Math.floor(time / 60000) * 60000;
    const result = metrics.query({
        ...query,
        instanceIds: ["source-255"],
        from: new Date(to - 60000).toISOString(),
        to: new Date(to).toISOString(),
    });
    expect(result.rejectedBatches).toBe(0);
    expect(result.sources[0]?.status).toBe("available");
    expect(metrics.processSamples(processSample).samples).toHaveLength(33);
});

test("receipt capacity remains bounded, exact retries work at capacity and expiry recovers", () => {
    let time = now;
    const metrics = new MetricsWindow(() => time);
    const last = batch(0);
    for (let index = 0; index < 131071; index++) {
        metrics.append("a", batch(0));
    }
    metrics.append("a", last);
    expect(() => metrics.append("a", batch(0))).toThrow("CAPACITY_EXCEEDED");
    expect(() => metrics.append("a", last)).not.toThrow();
    expect(() => metrics.append("a", { ...last, droppedRequests: 1 })).toThrow("BATCH_CONFLICT");
    expect(metrics.query(query).points[0]?.requests).toBe(0);
    time += 3600000;
    expect(() =>
        metrics.append("a", {
            ...batch(0),
            minute: new Date(time).toISOString(),
            process: { ...processSample, sampledAt: new Date(time).toISOString() },
        }),
    ).not.toThrow();
});

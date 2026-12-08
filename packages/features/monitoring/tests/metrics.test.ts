import { expect, test } from "bun:test";
import { MetricsWindow } from "../src/core/MetricsWindow";
import { metricsResult } from "../src/schemas/results";
import { batch, now, query, processSample } from "./fixture";

test("metrics merge histogram populations, preserve instance identity and deduplicate exact retries", () => {
    const metrics = new MetricsWindow(() => now);
    const first = batch(99);
    metrics.append("a", first);
    metrics.append("a", first);
    const slow = batch();
    slow.histogram.fill(0);
    slow.histogram[14] = 1;
    slow.durationSumMs = 10000;
    slow.serverErrors = 1;
    metrics.append("a", slow);
    metrics.append("b", batch(2));
    const result = metricsResult.parse(metrics.query(query));
    expect(result.points).toHaveLength(2);
    expect(result.points[0]).toMatchObject({
        instanceId: "a",
        requests: 100,
        serverErrors: 1,
        p95Ms: 16,
        meanMs: 109.9,
    });
    expect(result.points[1]).toMatchObject({ instanceId: "b", requests: 2 });
    expect(() => metrics.append("a", { ...first, serverErrors: 1 })).toThrow("BATCH_CONFLICT");
    expect(metrics.query(query)).toEqual(result);
    expect(metrics.processSamples(processSample).samples).toHaveLength(2);
});

test("invalid input refuses before mutation, clocks and source selection are bounded", () => {
    const metrics = new MetricsWindow(() => now);
    for (const invalid of [
        { ...batch(), count: 10 },
        { ...batch(), durationSumMs: 1000 },
        { ...batch(), durationSumMs: 0 },
        { ...batch(), process: { ...processSample, sampledAt: "invalid" } },
        { ...batch(), minute: new Date(now - 3600001).toISOString() },
        { ...batch(), serverErrors: 2 },
        { ...batch(), process: { ...processSample, sampledAt: new Date(now + 60001).toISOString() } },
    ]) {
        expect(() => metrics.append("a", invalid)).toThrow();
    }
    expect(metrics.query(query).points).toEqual([]);
    expect(metrics.query(query).sources.every((source) => source.status === "unavailable")).toBe(true);
    for (const invalid of [
        { ...query, instanceIds: ["a", "a"] },
        { ...query, intervalSeconds: 61 },
        { ...query, from: new Date(now - 3600001).toISOString() },
        { ...query, to: new Date(now + 60000).toISOString() },
    ]) {
        expect(() => metrics.query(invalid)).toThrow();
    }
});

test("cardinality refuses atomically, expiration frees capacity, stale processes are explicit", () => {
    let time = now;
    const metrics = new MetricsWindow(() => time);
    for (let index = 0; index < 256; index++) {
        metrics.append(`instance-${index}`, batch());
    }
    expect(() => metrics.append("overflow", batch())).toThrow("CAPACITY_EXCEEDED");
    expect(metrics.query({ ...query, instanceIds: ["overflow"] }).points).toEqual([]);
    time += 120000;
    expect(
        metrics.processSamples({ ...processSample, sampledAt: new Date(time).toISOString() }).samples[1]?.stale,
    ).toBe(true);
    time += 3600000;
    metrics.append("new", {
        ...batch(),
        minute: new Date(time).toISOString(),
        process: { ...processSample, sampledAt: new Date(time).toISOString() },
    });
    expect(
        metrics.query({
            ...query,
            instanceIds: ["new"],
            from: new Date(time - 60000).toISOString(),
            to: new Date(time).toISOString(),
        }).sources[0]?.status,
    ).toBe("available");
});

test("the last full hour remains queryable between UTC minute boundaries", () => {
    const metrics = new MetricsWindow(() => now + 45000);
    expect(() => metrics.query({ ...query, from: new Date(now - 3600000).toISOString() })).not.toThrow();
    expect(() => metrics.query({ ...query, from: new Date(now - 3660000).toISOString() })).toThrow();
});

test("minute-boundary clock tolerance cannot expand the one-hour query or output budget", () => {
    const metrics = new MetricsWindow(() => now + 59500);
    expect(() =>
        metrics.query({
            ...query,
            from: new Date(now - 3600000).toISOString(),
            to: new Date(now + 60000).toISOString(),
        }),
    ).toThrow("INVALID_INPUT");
    expect(() =>
        metrics.query({
            ...query,
            from: new Date(now - 3540000).toISOString(),
            to: new Date(now + 60000).toISOString(),
        }),
    ).not.toThrow();
});

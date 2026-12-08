import { expect, test } from "bun:test";
import { MetricCollector } from "../src/core/MetricCollector";
import type { MetricBatch } from "../src/schemas/metrics";
import { now, processSample } from "./fixture";

test("HTTP completion collection counts status classes independently, with identical uncertain retries", async () => {
    const sent: MetricBatch[] = [];
    let failed = true;
    const collector = new MetricCollector({
        now: () => now,
        process: () => processSample,
        send: async (batch) => {
            sent.push(structuredClone(batch));
            if (failed) {
                throw new Error("Uncertain acknowledgement");
            }
        },
    });
    try {
        collector.record(200, 3);
        collector.record(404, 5);
        collector.record(503, 10);
        await collector.flush();
        failed = false;
        await collector.flush();
        expect(sent[1]).toEqual(sent[0]);
        expect(sent[0]).toMatchObject({ count: 3, clientErrors: 1, serverErrors: 1, durationSumMs: 18 });
    } finally {
        await collector.close();
    }
});

test("offline queues stay bounded and expose request loss after recovery", async () => {
    let failed = true;
    const sent: MetricBatch[] = [];
    const collector = new MetricCollector({
        now: () => now,
        process: () => processSample,
        send: async (batch) => {
            if (failed) {
                throw new Error("offline");
            }
            sent.push(structuredClone(batch));
        },
    });
    try {
        for (let index = 0; index < 20; index++) {
            collector.record(200, 1);
            await collector.flush();
        }
        failed = false;
        await collector.flush();
        expect(sent).toHaveLength(8);
        await collector.flush();
        expect(sent.reduce((sum, batch) => sum + batch.droppedRequests, 0)).toBe(12);
    } finally {
        await collector.close();
    }
});

test("shutdown releases an instance collector when its dispatched transport stalls", async () => {
    const collector = new MetricCollector({
        now: () => now,
        process: () => processSample,
        closeGraceMs: 5,
        send: () => new Promise(() => {}),
    });
    collector.record(200, 1);
    const started = performance.now();
    await collector.close();
    expect(performance.now() - started).toBeLessThan(100);
    collector.record(500, 1);
    await collector.flush();
});

test("expired retries release capacity and report loss in a fresh heartbeat", async () => {
    let time = now;
    let online = false;
    const sent: MetricBatch[] = [];
    const collector = new MetricCollector({
        now: () => time,
        process: () => ({ ...processSample, sampledAt: new Date(time).toISOString() }),
        send: async (batch) => {
            if (!online) {
                throw new Error("offline");
            }
            sent.push(structuredClone(batch));
        },
    });
    try {
        collector.record(200, 1);
        await collector.flush();
        time += 3600001;
        online = true;
        await collector.flush();
        expect(sent).toHaveLength(1);
        expect(sent[0]?.droppedRequests).toBe(1);
        expect(Date.parse(sent[0]!.minute)).toBeGreaterThan(now);
    } finally {
        await collector.close();
    }
});

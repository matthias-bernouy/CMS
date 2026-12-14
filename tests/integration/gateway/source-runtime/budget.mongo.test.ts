import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { beforeDispatchBackoff } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/composition/execution/agent/state/recovery/backpressure";
import {
    NativeSourceMachineBudget,
    SourceMachineWindowExhausted,
} from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/authority/budget";
import { sourceExchangeFixture } from "../../../../packages/platform/gateway/tests/http/sources/fixture";
import { contentMongo } from "../../content/mongo";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native durable machine budgets", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("atomic call limits survive reopening and isolate identical installation IDs by Source, CMS and site", async () => {
        const db = mongo.client.db(`source_budget_${crypto.randomUUID()}`);
        const f = await sourceExchangeFixture();
        const scope = { instanceId: f.exchange.claims.instanceId, siteId: f.exchange.claims.siteId };
        const start = Date.now();
        const now = () => start;
        let budget = new NativeSourceMachineBudget(db, scope, now);
        await budget.init();
        const request = {
            ...f.exchange,
            claims: {
                ...f.exchange.claims,
                actor: {
                    kind: "source" as const,
                    source: { ...f.exchange.claims.source, sourceId: "example/origin" },
                    installationId: "same-id",
                    credentialFingerprint: `sha256:${"a".repeat(64)}`,
                },
            },
        };
        await budget.consume(request);
        budget = new NativeSourceMachineBudget(db, scope, now);
        const results = await Promise.allSettled(Array.from({ length: 135 }, () => budget.consume(request)));
        expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(119);
        for (const result of results.filter((value) => value.status === "rejected")) {
            expect(result.reason).toMatchObject({ code: "rate_limited" });
            expect(result.reason).toBeInstanceOf(SourceMachineWindowExhausted);
        }
        const rows = db.collection("cms_source_capability_usage");
        expect((await rows.find({}).toArray()).map(({ calls }) => calls).sort()).toEqual([120, 120]);
        await budget.consume({
            ...request,
            claims: {
                ...request.claims,
                actor: {
                    ...request.claims.actor,
                    source: { ...request.claims.actor.source, sourceId: "example/other" },
                },
            },
        });
        for (const other of [
            { ...scope, instanceId: "other:cms" },
            { ...scope, siteId: "other-site" },
        ]) {
            const isolated = new NativeSourceMachineBudget(db, other, now);
            await isolated.consume({ ...request, claims: { ...request.claims, ...other } });
        }
        expect(await rows.countDocuments()).toBe(7);
        let sent = 0;
        const delays: number[] = [];
        await beforeDispatchBackoff(
            async () => {
                await budget.consume(request);
                sent++;
            },
            AbortSignal.timeout(5000),
            undefined,
            async (delay) => {
                delays.push(delay);
                budget = new NativeSourceMachineBudget(db, scope, () => start + 60_000);
            },
        );
        expect(delays).toEqual([1000]);
        expect(sent).toBe(1);
        const snapshot = await rows.find({}).sort({ _id: 1 }).toArray();
        await expect(
            budget.consume({ ...request, claims: { ...request.claims, instanceId: "foreign:cms" } }),
        ).rejects.toMatchObject({ code: "not_authorized" });
        expect(await rows.find({}).sort({ _id: 1 }).toArray()).toEqual(snapshot);
    });

    test("byte reservations bound unknown streams; corrupt arrays, decimals and formats refuse without repair", async () => {
        const db = mongo.client.db(`source_budget_${crypto.randomUUID()}`);
        const f = await sourceExchangeFixture();
        const scope = { instanceId: f.exchange.claims.instanceId, siteId: f.exchange.claims.siteId };
        const budget = new NativeSourceMachineBudget(db, scope, () => Date.parse("2026-12-13T10:00:00Z"));
        await budget.init();
        const request = {
            ...f.exchange,
            claims: {
                ...f.exchange.claims,
                actor: {
                    kind: "source" as const,
                    source: f.exchange.claims.source,
                    installationId: "same-id",
                    credentialFingerprint: `sha256:${"a".repeat(64)}`,
                },
            },
        };
        const stream = new ReadableStream<Uint8Array>();
        await expect(budget.consume({ ...request, body: stream, bodyLimit: 64 * 1024 * 1024 })).rejects.toMatchObject({
            code: "rate_limited",
        });
        await expect(
            budget.consume({ ...request, body: stream, bodyLimit: 64 * 1024 * 1024 }),
        ).rejects.not.toBeInstanceOf(SourceMachineWindowExhausted);
        await stream.cancel();
        const rows = db.collection("cms_source_capability_usage");
        expect(await rows.countDocuments()).toBe(0);
        await budget.consume(request);
        const originals = await rows.find({}).toArray();
        for (const invalid of [
            { calls: [1] },
            { calls: 1.5 },
            { bytes: [0] },
            { bytes: -1 },
            { format: ["ulvia-source-machine-budget/v1"] },
            { expiresAt: [originals[0]!.expiresAt] },
        ]) {
            await rows.deleteMany({});
            await rows.insertMany(originals.map((row) => ({ ...row, ...invalid })));
            const before = await rows.find({}).sort({ _id: 1 }).toArray();
            await expect(budget.consume(request)).rejects.toMatchObject({ code: "rate_limited" });
            expect(await rows.find({}).sort({ _id: 1 }).toArray()).toEqual(before);
        }
    });
});

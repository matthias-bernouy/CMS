import { test, expect } from "bun:test";
import { ResourceQuotas, resourceNames } from "@bernouy/resource-quotas";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import type { QuotaAllocation, QuotaPolicy, ResourceVector, QuotaOwner } from "@bernouy/resource-quotas";
import { contentMongo } from "../content/mongo";
const native = process.env.ULVIA_RUN_SANDBOX_MONGO === "1" ? test : test.skip;
native(
    "concurrent quota reservations survive restart and reject foreign or repeated settlement",
    async () => {
        const mongo = await contentMongo();
        const database = mongo.client.db("sandbox_quota_" + crypto.randomUUID().replaceAll("-", ""));
        try {
            const store = new MongoQuotaStore(database);
            const owner: QuotaOwner = { instanceId: "proof-instance", installationId: "provider-a" };
            const vector = Object.fromEntries(resourceNames.map((name) => [name, 1000])) as ResourceVector;
            const allocation: QuotaAllocation = {
                revision: 1,
                enabled: true,
                limits: { ...vector, "sandbox.active": 2, "sandbox.memoryBytes": 1024 },
                currency: "USD",
                maxReservations: 32,
                retainedPeriods: 2,
                period: "utc-calendar-month",
            };
            const policy: QuotaPolicy = { revision: 1, enabled: true, limits: { ...allocation.limits } };
            const authority = {
                source: async () => {},
                administration: async () => {},
                policy: async () => {},
                usage: async () => {},
                settlement: async () => {},
            };
            const options = { instanceId: owner.instanceId, store, authority, now: () => Date.now() };
            const service = new ResourceQuotas(options);
            await service.initialize(allocation, policy);
            const requests = Array.from({ length: 12 }, (_, index) => ({
                id: `request-${index}`,
                owner: { ...owner, installationId: `provider-${index}` },
                jobId: `job-${index}`,
                epoch: 1,
                deadline: Date.now() + 60000,
                amounts: { "sandbox.active": 1, "sandbox.memoryBytes": 512 },
            }));
            const results = await Promise.allSettled(
                requests.map((request) =>
                    new ResourceQuotas({ ...options, store: new MongoQuotaStore(database) }).reserve(request),
                ),
            );
            const successes = results.flatMap((result, index) =>
                result.status === "fulfilled" ? [requests[index]!] : [],
            );
            expect(successes).toHaveLength(2);
            expect((await service.usage()).reserved["sandbox.active"]).toBe(2);
            const restarted = new ResourceQuotas({ ...options, store: new MongoQuotaStore(database) });
            const first = successes[0]!;
            expect(await restarted.reserve(first)).toEqual(await service.reserve(first));
            await restarted.markUnknown(first.owner, first.id);
            expect((await restarted.usage()).unresolved).toBe(true);
            expect(await restarted.settle({ ...owner, installationId: "foreign" }, first.id, {})).toBe(false);
            expect((await restarted.usage()).reserved["sandbox.active"]).toBe(2);
            expect(await restarted.settle(first.owner, first.id, {})).toBe(true);
            expect(await restarted.settle(first.owner, first.id, {})).toBe(false);
            expect((await restarted.usage()).reserved["sandbox.active"]).toBe(1);
        } finally {
            await database.dropDatabase();
            await mongo.close();
        }
    },
    30000,
);

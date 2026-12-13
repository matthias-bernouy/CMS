import { MongoClient } from "mongodb";
import { expect } from "bun:test";
import { resolve, join } from "node:path";
import { isIP } from "node:net";
import { ResourceQuotas, resourceNames } from "@bernouy/resource-quotas";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import type { QuotaAllocation, QuotaPolicy, ResourceVector, QuotaOwner } from "@bernouy/resource-quotas";
process.umask(0o077);
const root = resolve(import.meta.dir, "../../../artifacts/agent-lab");
const config = await Bun.file(join(root, "config.json")).json();
if (!/^ulvia-lab-[a-f0-9]{8}$/u.test(config.network)) {
    throw new Error("Unexpected lab network");
}
const inspect = Bun.spawn(
    ["docker", "inspect", "--format", "{{json .NetworkSettings.Networks}}", `${config.network}-agent-mongo`],
    { stdout: "pipe", stderr: "ignore" },
);
const networks = JSON.parse(await new Response(inspect.stdout).text());
if (await inspect.exited) {
    throw new Error("Lab Mongo is not available");
}
const host = networks[config.network]?.IPAddress;
if (typeof host !== "string" || isIP(host) !== 4) {
    throw new Error("Lab Mongo IP is not available");
}
const client = new MongoClient(`mongodb://${host}:27017`, { serverSelectionTimeoutMS: 5000 });
await client.connect();
const database = client.db(`resource_quota_proof_${crypto.randomUUID().replaceAll("-", "")}`);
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
    const successes = results.flatMap((result, index) => (result.status === "fulfilled" ? [requests[index]!] : []));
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
    await Bun.write(
        join(root, "validation/quota-mongo.json"),
        JSON.stringify(
            {
                passed: true,
                workers: 12,
                accepted: successes.length,
                activeLimit: 2,
                memoryLimit: 1024,
                restartRetainedReservations: true,
                foreignSettlementRefused: true,
                repeatedSettlementDidNotReleaseAnotherSlot: true,
                purpose:
                    "Atomic accounting proof; settlement authority is an explicit test fixture, not managed-worker termination proof",
            },
            null,
            2,
        ),
    );
    console.log(
        "PASS: standalone Mongo CAS, 12 worker contenders, shared Provider limits, restart and ownership refusals",
    );
} finally {
    await database.dropDatabase();
    await client.close();
}

import { expect, test } from "bun:test";
import { Sandboxes } from "@bernouy/sandbox-service";
import type { Environment, SandboxEnvironments } from "@bernouy/sandbox-service";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { JobStore } from "@bernouy/system-jobs";
const context: ProviderCapabilityInvocationContext = {
    siteId: "site-a",
    providerId: "provider",
    sourceInstallationId: "owner-a",
    requestId: "request",
    contractVersion: "1.0.0",
};
test("durable creation intent prevents duplicate boots and foreign Providers cannot borrow an environment", async () => {
    const rows = new Map<string, Environment>();
    const key = (owner: string, id: string) => JSON.stringify([owner, id]);
    const store: SandboxEnvironments = {
        get: async (owner, id) => structuredClone(rows.get(key(owner, id)) ?? null),
        insert: async (owner, value) => {
            const id = key(owner, value.id);
            if (rows.has(id)) {
                return false;
            }
            rows.set(id, structuredClone(value));
            return true;
        },
        replace: async (owner, value, epoch) => {
            const id = key(owner, value.id);
            if (rows.get(id)?.epoch !== epoch) {
                return false;
            }
            rows.set(id, structuredClone(value));
            return true;
        },
    };
    const ready = Promise.withResolvers<void>();
    let boots = 0,
        stops = 0;
    const jobs: JobStore = {
        get: async () => null,
        insert: async () => true,
        next: async () => null,
        replace: async () => true,
        interrupted: async () => [],
    };
    const sandbox = new Sandboxes(
        {
            owner: async (ctx) => {
                if (ctx.siteId !== "site-a" || !ctx.sourceInstallationId) {
                    throw new Error("Forbidden");
                }
                return ctx.sourceInstallationId;
            },
            current: async () => {},
        },
        store,
        {
            create: async () => {
                boots++;
                await ready.promise;
            },
            execute: async () => ({ logs: [] }),
            close: async () => {
                stops++;
            },
        },
        { store: jobs, maximumSeconds: 30, now: Date.now },
    );
    const environmentId = crypto.randomUUID();
    const first = sandbox.create(context, { environmentId, profileRef: "javascript" });
    for (let i = 0; !boots && i < 20; i++) {
        await Bun.sleep(1);
    }
    expect((await sandbox.create(context, { environmentId, profileRef: "javascript" })).state).toBe("suspended");
    expect(boots).toBe(1);
    await expect(sandbox.get({ ...context, sourceInstallationId: "owner-b" }, environmentId)).rejects.toThrow(
        "NOT_FOUND",
    );
    await expect(
        sandbox.create(context, { environmentId: crypto.randomUUID(), profileRef: "arbitrary-host-profile" }),
    ).rejects.toThrow("INVALID_INPUT");
    await expect(
        sandbox.create(context, { environmentId: crypto.randomUUID(), profileRef: "browser" }),
    ).rejects.toThrow("INVALID_INPUT");
    expect(rows.size).toBe(1);
    ready.resolve();
    const environment = await first;
    expect(environment.state).toBe("active");
    await sandbox.remove(context, { environmentId, expectedEpoch: environment.epoch });
    expect(stops).toBe(1);
    const deleted = await sandbox.get(context, environmentId);
    expect(deleted.state).toBe("deleted");
    await sandbox.remove(context, { environmentId, expectedEpoch: deleted.epoch });
    expect(stops).toBe(1);
    await expect(
        sandbox.start(context, { environmentId, executionId: crypto.randomUUID(), expectedEpoch: 1, code: "mutate()" }),
    ).rejects.toThrow("STALE_TARGET");
});

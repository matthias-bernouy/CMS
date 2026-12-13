import { expect, test } from "bun:test";
import { budgetSandbox } from "../../../../src/runtime/instances/composition/execution/accounting/computation";
import { ExecutionCapacity } from "../../../../src/runtime/instances/composition/execution/accounting/capacity";
import type { ExecutionProfile } from "../../../../src/runtime/instances/composition/execution/profile";
import type { Environment, SandboxExecutionBackend } from "@bernouy/sandbox-service";
const profile: ExecutionProfile["javascript"] = {
    root: "/assets",
    rootfs: "/assets/rootfs",
    workspaceTemplate: "/assets/workspace",
    directory: "/state",
    hostMemoryMiB: 768,
    guestMemoryMiB: 256,
    cpus: 1,
    processes: 64,
    maximumFileBytes: 1024 ** 3,
    maximumMachines: 1,
    launcherImage: `image@sha256:${"a".repeat(64)}`,
};
const environment: Environment = {
    id: crypto.randomUUID(),
    epoch: 1,
    profileRef: "javascript",
    state: "active",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
};
test("compute refuses before boot without quota and releases physical slots independently of a failed ledger acknowledgement", async () => {
    const capacity = new ExecutionCapacity();
    let booted = 0,
        stopped = 0,
        settled = 0,
        denyHold = true,
        denyStop = true,
        denySettlement = true;
    const budgets = {
        async hold(_owner: string, id: string) {
            if (denyHold) {
                throw new Error("Quota refused");
            }
            return { id, owner: { instanceId: "instance", installationId: "provider" } };
        },
        async unknown() {},
        async stopped() {
            settled++;
            if (denySettlement) {
                throw new Error("Ledger unavailable");
            }
        },
    };
    const backend: SandboxExecutionBackend = {
        async create() {
            booted++;
        },
        async execute() {
            return { logs: [] };
        },
        async close() {
            if (denyStop) {
                throw new Error("Stop unknown");
            }
            stopped++;
        },
    };
    const managed = budgetSandbox(backend, budgets, profile, capacity);
    await expect(managed.create("owner", environment, AbortSignal.timeout(1000))).rejects.toThrow("Quota refused");
    expect(booted).toBe(0);
    const available = capacity.claim("javascript", 1);
    available();
    denyHold = false;
    await managed.create("owner", environment, AbortSignal.timeout(1000));
    await expect(managed.close("owner", environment, AbortSignal.timeout(1000))).rejects.toThrow("Stop unknown");
    expect(settled).toBe(0);
    expect(() => capacity.claim("javascript", 1)).toThrow("capacity");
    denyStop = false;
    await expect(managed.close("owner", environment, AbortSignal.timeout(1000))).rejects.toThrow("Ledger unavailable");
    const physicallyFree = capacity.claim("javascript", 1);
    physicallyFree();
    expect(stopped).toBe(1);
    denySettlement = false;
    await managed.settleStopped();
    expect(settled).toBe(2);
    await managed.settleStopped();
    expect(settled).toBe(2);
});

import type { WorkspacePoolAccounting } from "@bernouy/sandbox-service";
import type { ExecutionBudgets } from "../budgets";
import { QuotaError } from "@bernouy/resource-quotas";
import { SandboxWorkspaceError } from "@bernouy/sandbox-service";
export function workspaceAccounting(budgets: Pick<ExecutionBudgets, "hold" | "stopped">): WorkspacePoolAccounting {
    const mib = 1024 ** 2,
        overhead = 64 * mib;
    const hold: ExecutionBudgets["hold"] = async (...args) => {
        try {
            return await budgets.hold(...args);
        } catch (error) {
            if (error instanceof QuotaError) {
                throw new SandboxWorkspaceError(
                    error.code === "QUOTA_EXCEEDED"
                        ? "QUOTA_EXCEEDED"
                        : error.code === "ALLOCATION_DISABLED"
                          ? "FORBIDDEN"
                          : "CORE_UNAVAILABLE",
                );
            }
            throw error;
        }
    };
    return {
        async holdPersistent(entry) {
            await hold(entry.owner, `workspace-storage:${entry.id}`, {
                "sandbox.environments": 1,
                "sandbox.diskBytes": entry.resources.diskBytes,
                "sandbox.snapshotBytes": entry.resources.diskBytes + entry.resources.guestMemoryMiB * mib + overhead,
            });
        },
        async holdCompute(entry) {
            if (!entry.compute) {
                throw new Error("Compute admission identity is missing");
            }
            const memory = entry.resources.guestMemoryMiB * mib;
            await hold(entry.owner, `workspace-compute:${entry.id}:${entry.compute}`, {
                "sandbox.active": 1,
                "sandbox.vcpus": entry.resources.cpus,
                "sandbox.memoryBytes": entry.resources.hostMemoryMiB * mib,
                // New sealed generation, capture headroom and the pinned restored RAM backing.
                "sandbox.snapshotBytes": Math.max(entry.resources.diskBytes + memory, 2 * memory) + memory + overhead,
            });
        },
        async releaseCompute(entry) {
            if (entry.compute) {
                await budgets.stopped(entry.owner, `workspace-compute:${entry.id}:${entry.compute}`);
            }
        },
        async releasePersistent(entry) {
            await budgets.stopped(entry.owner, `workspace-storage:${entry.id}`);
        },
    };
}

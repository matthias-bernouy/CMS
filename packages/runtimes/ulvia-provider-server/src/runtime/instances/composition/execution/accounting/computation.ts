import type { ExecutionCapacity } from "./capacity";
import type { Environment, SandboxExecutionBackend } from "@bernouy/sandbox-service";
import type { ExecutionProfile } from "../profile";
import type { ExecutionBudgets } from "./budgets";
const amounts = (profile: ExecutionProfile["javascript"]) => ({
    "sandbox.active": 1,
    "sandbox.vcpus": profile.cpus,
    "sandbox.memoryBytes": profile.hostMemoryMiB * 1024 * 1024,
    "sandbox.diskBytes": 512 * 1024 * 1024,
});
export function budgetSandbox(
    backend: SandboxExecutionBackend,
    budgets: Pick<ExecutionBudgets, "hold" | "unknown" | "stopped">,
    profile: ExecutionProfile["javascript"],
    capacity: ExecutionCapacity,
): SandboxExecutionBackend & { settleStopped(): Promise<void> } {
    const resources = new Map<string, { owner: string; environment: Environment }>();
    const slots = new Map<string, () => void>();
    const managed: SandboxExecutionBackend & { settleStopped(): Promise<void> } = {
        async settleStopped() {
            const results = await Promise.allSettled(
                [...resources.values()].map(({ owner, environment }) =>
                    managed.close(owner, environment, AbortSignal.timeout(10000)),
                ),
            );
            const failures = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
            if (failures.length) {
                throw new AggregateError(
                    failures.map((result) => result.reason),
                    "Sandbox settlement requires reconciliation",
                );
            }
        },
        async create(owner, environment, signal) {
            if (environment.profileRef !== "javascript") {
                throw new Error();
            }
            const key = JSON.stringify([owner, environment.id, environment.epoch]);
            if (slots.has(key)) {
                throw new Error("Sandbox creation is already admitted");
            }
            const release = capacity.claim("javascript", profile.maximumMachines);
            let ticket;
            try {
                ticket = await budgets.hold(
                    owner,
                    `sandbox-compute:${environment.id}:${environment.epoch}`,
                    amounts(profile),
                );
            } catch (error) {
                release();
                throw error;
            }
            slots.set(key, release);
            resources.set(key, { owner, environment: structuredClone(environment) });
            try {
                await backend.create(owner, environment, signal);
            } catch (error) {
                try {
                    await managed.close(owner, environment, AbortSignal.timeout(10000));
                } catch {
                    await budgets.unknown(ticket);
                }
                throw error;
            }
        },
        execute: (...args) => backend.execute(...args),
        async close(owner, environment, signal) {
            await backend.close(owner, environment, signal);
            const key = JSON.stringify([owner, environment.id, environment.epoch]);
            slots.get(key)?.();
            slots.delete(key);
            await budgets.stopped(owner, `sandbox-compute:${environment.id}:${environment.epoch}`);
            resources.delete(key);
        },
    };
    return managed;
}

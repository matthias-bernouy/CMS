import type { JobOptions } from "@bernouy/system-jobs";
import { SystemJobError } from "@bernouy/system-jobs";
import { QuotaError } from "@bernouy/resource-quotas";
import { SandboxWorkspaceError } from "@bernouy/sandbox-service";
import type { ExecutionBudgets } from "./budgets";
/** Admission precedes job persistence and dispatch. Retained receipt capacity is never an active-compute budget. */
export function executionAccounting(
    budgets: Pick<ExecutionBudgets, "hold">,
    mode: "ephemeral" | "workspace",
): Pick<JobOptions, "admit"> {
    return {
        async admit(job) {
            try {
                await budgets.hold(job.owner, `execution-retained:${job.id}`, {
                    "sandbox.executions": 1,
                    "sandbox.executionBytes": 1024 * 1024,
                });
            } catch (error) {
                if (!(error instanceof QuotaError)) {
                    throw error;
                }
                if (mode === "workspace") {
                    throw new SandboxWorkspaceError(
                        error.code === "QUOTA_EXCEEDED"
                            ? "QUOTA_EXCEEDED"
                            : error.code === "ALLOCATION_DISABLED"
                              ? "FORBIDDEN"
                              : error.code === "BUSY"
                                ? "BUSY"
                                : "CORE_UNAVAILABLE",
                    );
                }
                // The retained ephemeral contract declares FORBIDDEN, not QUOTA_EXCEEDED.
                throw new SystemJobError(
                    ["QUOTA_EXCEEDED", "ALLOCATION_DISABLED"].includes(error.code) ? "FORBIDDEN" : "CORE_UNAVAILABLE",
                );
            }
        },
    };
}

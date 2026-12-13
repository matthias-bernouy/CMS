import { createHash } from "node:crypto";
import type { Job, JobStore } from "@bernouy/system-jobs";
import type { ExecutionBudgets } from "../budgets";
import { inferenceAccounting } from "../inference";
/** Compact only a confirmed terminal child result. Immutable input digests keep old start retries non-executable. */
export async function compactReceipt(
    jobs: JobStore,
    budgets: ExecutionBudgets,
    owner: string,
    id: string,
    runId: string,
) {
    let job = await jobs.get(owner, id);
    if (
        !job ||
        !["succeeded", "failed"].includes(job.state) ||
        !["llm.requests", "sandbox.workspace-executions"].includes(job.kind)
    ) {
        return;
    }
    const encoded = job.outputJson ? JSON.parse(job.outputJson) : null;
    if (encoded?.retained !== false) {
        const marker = {
            retained: false,
            resultDigest: `sha256:${createHash("sha256")
                .update(job.outputJson ?? "null")
                .digest("hex")}`,
            ...(job.kind === "llm.requests" && job.state === "succeeded" ? { usage: encoded.usage } : {}),
        };
        const next: Job = {
            ...job,
            revision: job.revision + 1,
            inputJson: JSON.stringify({ retained: false, inputDigest: job.inputDigest }),
            contextJson: JSON.stringify({
                retained: false,
                contextDigest: `sha256:${createHash("sha256").update(job.contextJson).digest("hex")}`,
            }),
            outputJson: JSON.stringify(marker),
        };
        if (!(await jobs.replace(next, job.revision))) {
            throw new Error("Receipt compaction conflict");
        }
        job = next;
    }
    const target = `agent-receipts:${runId}`;
    if (job.kind === "llm.requests") {
        await inferenceAccounting(budgets).settled!(job, job.state === "succeeded");
        const reservation = `inference:${id}:retained`;
        await budgets.retainReceipt(owner, reservation, { "llm.eventBytes": 4096 });
        await budgets.compacted(owner, [`${reservation}:retained`], target);
    } else {
        const reservation = `execution-retained:${id}`;
        await budgets.retainReceipt(owner, reservation, { "sandbox.executionBytes": 4096 });
        await budgets.compacted(owner, [`${reservation}:retained`], target);
    }
}

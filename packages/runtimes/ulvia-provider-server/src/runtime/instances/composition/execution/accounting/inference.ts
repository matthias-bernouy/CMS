import type { JobOptions } from "@bernouy/system-jobs";
import type { ExecutionBudgets } from "./budgets";
import { QuotaError } from "@bernouy/resource-quotas";
import { SystemJobError } from "@bernouy/system-jobs";
const stoppedInferenceCode =
    /^INFERENCE_STOPPED_(?:TIMEOUT|INTERRUPTED|RATE_LIMIT|AUTHENTICATION|CONTEXT_LIMIT|TRANSPORT|PROCESS_EXIT|INVALID_EVENTS|UNEXPECTED_TOOL|INVALID_RESULT|MISSING_USAGE|OUTPUT_LIMIT)$/u;
/** Reserve a conservative inference ceiling before queue persistence; unknown outcomes keep the reservation. */
export function inferenceAccounting(budgets: ExecutionBudgets): Pick<JobOptions, "admit" | "settled"> {
    return {
        async admit(job) {
            const input = JSON.parse(job.inputJson);
            if (Buffer.byteLength(input.prompt) + Buffer.byteLength(input.responseSchemaJson) + 16384 > 512000) {
                throw new Error("Inference input ceiling exceeded");
            }
            try {
                await budgets.hold(
                    job.owner,
                    `inference:${job.id}`,
                    {
                        "llm.active": 1,
                        "llm.requests": 1,
                        "llm.inputTokens": 512000,
                        "llm.outputTokens": 32768,
                        "llm.eventBytes": 1024 * 1024,
                    },
                    Date.parse(job.deadlineAt),
                );
            } catch (error) {
                if (error instanceof QuotaError) {
                    throw new SystemJobError("FORBIDDEN");
                }
                throw error;
            }
        },
        async settled(job, dispatched) {
            const ticket = { owner: JSON.parse(job.owner) as [string, string, string], id: `inference:${job.id}` };
            const owner = { instanceId: ticket.owner[0], installationId: ticket.owner[2] };
            if (job.state === "succeeded" && job.outputJson) {
                const output = JSON.parse(job.outputJson);
                await budgets.settled(
                    { owner, id: ticket.id },
                    {
                        "llm.requests": 1,
                        "llm.inputTokens": output.usage.input,
                        "llm.outputTokens": output.usage.output,
                    },
                    { "llm.eventBytes": 1024 * 1024 },
                );
            } else if (!dispatched) {
                await budgets.settled({ owner, id: ticket.id }, {}, { "llm.eventBytes": 1024 * 1024 });
            } else if (job.state === "uncertain" && stoppedInferenceCode.test(job.error?.code ?? "")) {
                // A trusted local adapter confirmed child termination. Charge the full admitted ceiling,
                // explicitly retaining unknown exact metering in the job diagnostic instead of charging zero.
                await budgets.settled(
                    { owner, id: ticket.id },
                    {
                        "llm.requests": 1,
                        "llm.inputTokens": 512000,
                        "llm.outputTokens": 32768,
                    },
                    { "llm.eventBytes": 1024 * 1024 },
                );
            } else {
                await budgets.unknown({ owner, id: ticket.id });
            }
        },
    };
}

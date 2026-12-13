import { isTraceContext, runWithTraceContext } from "@bernouy/logging/tracing";
import type { Job, JobOptions } from "../interfaces/Jobs";
import { SystemJobError } from "./errors";
/** Restore the retained invocation as the parent of the durable job, including failure and settlement logs. */
export async function executeSystemJob(options: JobOptions, job: Job, abort: AbortController): Promise<boolean> {
    const execute = async () => {
        const revision = job.revision;
        job.state = "running";
        job.revision++;
        job.updatedAt = new Date(options.now()).toISOString();
        if (!(await options.store.replace(job, revision))) {
            return false;
        }
        const controller = new AbortController();
        const timeout = setTimeout(
            () => controller.abort(new DOMException("System job deadline exceeded", "TimeoutError")),
            Math.max(1, Date.parse(job.deadlineAt) - options.now()),
        );
        const shutdown = () => controller.abort();
        abort.signal.addEventListener("abort", shutdown, { once: true });
        let authorization: Promise<void> | undefined;
        const monitor = setInterval(() => {
            if (authorization || controller.signal.aborted) {
                return;
            }
            authorization = Promise.resolve()
                .then(() => options.authority.current(JSON.parse(job.contextJson)))
                .catch(() => controller.abort())
                .finally(() => {
                    authorization = undefined;
                });
        }, 1000);
        monitor.unref();
        let dispatched = false;
        try {
            controller.signal.throwIfAborted();
            await options.authority.current(JSON.parse(job.contextJson));
            controller.signal.throwIfAborted();
            await options.admit?.(structuredClone(job));
            controller.signal.throwIfAborted();
            const beforeDispatch = async () => {
                controller.signal.throwIfAborted();
                await options.authority.current(JSON.parse(job.contextJson));
                controller.signal.throwIfAborted();
                dispatched = true;
            };
            const output = await options.execute(structuredClone(job), controller.signal, beforeDispatch);
            const outputJson = JSON.stringify(output);
            if (!outputJson || Buffer.byteLength(outputJson) > 256 * 1024) {
                throw new Error("Job output exceeded retention bound");
            }
            job.outputJson = outputJson;
            job.state = "succeeded";
        } catch (error) {
            try {
                options.failure?.({ id: job.id, kind: job.kind }, error, dispatched);
            } catch {}
            job.state = dispatched ? "uncertain" : "failed";
            let diagnosticCode: string | undefined;
            try {
                const code = options.failureCode?.(error, dispatched);
                if (code && /^[A-Z][A-Z_]{0,100}$/u.test(code)) {
                    diagnosticCode = code;
                }
            } catch {
                /* Diagnostics cannot prevent terminal accounting and persistence. */
            }
            job.error = {
                code:
                    diagnosticCode ??
                    (dispatched
                        ? "OUTCOME_UNCERTAIN"
                        : error instanceof SystemJobError
                          ? error.code
                          : "CORE_UNAVAILABLE"),
                message: dispatched
                    ? "Inspect the affected resource before submitting more work."
                    : "The request failed before dispatch; inspect its code and operator diagnostics.",
            };
        } finally {
            clearInterval(monitor);
            await authorization;
            clearTimeout(timeout);
            abort.signal.removeEventListener("abort", shutdown);
        }
        await options.settled?.(structuredClone(job), dispatched);
        const runningRevision = job.revision;
        job.revision++;
        job.updatedAt = new Date(options.now()).toISOString();
        if (!(await options.store.replace(job, runningRevision))) {
            throw new SystemJobError("CORE_UNAVAILABLE");
        }
        return true;
    };
    let trace: unknown;
    try {
        trace = JSON.parse(job.contextJson).trace;
    } catch {}
    return isTraceContext(trace)
        ? runWithTraceContext({ traceId: trace.traceId, spanId: job.id, parentSpanId: trace.spanId }, execute)
        : execute();
}

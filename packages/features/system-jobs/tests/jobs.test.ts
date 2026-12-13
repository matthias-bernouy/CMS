import { expect, test } from "bun:test";
import { SystemJobs, SystemJobError } from "@bernouy/system-jobs";
import type { Job, JobOptions, JobStore } from "@bernouy/system-jobs";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
const context: ProviderCapabilityInvocationContext = {
    siteId: "site-a",
    providerId: "provider",
    requestId: "request",
    contractVersion: "1.0.0",
    sourceInstallationId: "owner-a",
    idempotencyKey: "request-key",
    http: { headers: new Headers({ authorization: "Bearer sensitive-secret" }) },
};
function fixture(
    execute: JobOptions["execute"],
    retain?: JobOptions["retain"],
    failure?: JobOptions["failure"],
    failureCode?: JobOptions["failureCode"],
) {
    const rows = new Map<string, Job>();
    let allowed = true;
    const settlements: Array<{ state: string; dispatched: boolean }> = [];
    const store: JobStore = {
        async get(owner, id) {
            const job = rows.get(id);
            return job?.owner === owner ? structuredClone(job) : null;
        },
        async insert(job) {
            if (rows.has(job.id)) {
                return false;
            }
            rows.set(job.id, structuredClone(job));
            return true;
        },
        async next(kind) {
            return structuredClone(
                [...rows.values()].find((job) => job.kind === kind && job.state === "queued") ?? null,
            );
        },
        async replace(job, revision) {
            if (rows.get(job.id)?.revision !== revision) {
                return false;
            }
            rows.set(job.id, structuredClone(job));
            return true;
        },
        async interrupted(kind, before, limit) {
            return [...rows.values()]
                .filter((job) => job.kind === kind && job.state === "running" && job.deadlineAt < before)
                .slice(0, limit)
                .map((job) => structuredClone(job));
        },
    };
    const current = async (ctx: ProviderCapabilityInvocationContext) => {
        if (!allowed || ctx.siteId !== "site-a" || !ctx.sourceInstallationId) {
            throw new Error("Forbidden");
        }
    };
    const jobs = new SystemJobs({
        kind: "inference.requests",
        retain,
        failure,
        failureCode,
        store,
        maximumSeconds: 30,
        now: Date.now,
        authority: {
            current,
            owner: async (ctx) => {
                await current(ctx);
                return ctx.sourceInstallationId!;
            },
        },
        execute,
        settled: async (job, dispatched) => {
            settlements.push({ state: job.state, dispatched });
        },
    });
    return {
        jobs,
        rows,
        settlements,
        revoke: () => {
            allowed = false;
        },
    };
}
test("revoked authority aborts an already dispatched long execution without waiting for another SDK call", async () => {
    let entered!: () => void,
        aborted = false;
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const f = fixture(async (_job, signal, dispatch) => {
        await dispatch();
        entered();
        await new Promise<void>((_resolve, reject) =>
            signal.addEventListener(
                "abort",
                () => {
                    aborted = true;
                    reject(new Error("Revoked"));
                },
                { once: true },
            ),
        );
        return {};
    });
    const queued = await f.jobs.start(context, {}),
        running = f.jobs.runOne();
    await started;
    f.revoke();
    await running;
    expect(aborted).toBe(true);
    expect(f.rows.get(queued.id)?.state).toBe("uncertain");
    expect(f.settlements).toEqual([{ state: "uncertain", dispatched: true }]);
}, 5000);
test("jobs drop bearer transport and isolate owners while preserving one keyed result", async () => {
    let calls = 0;
    const f = fixture(async (_job, _signal, dispatch) => {
        await dispatch();
        calls++;
        return { answer: 42 };
    });
    const job = await f.jobs.start(context, { prompt: "private" });
    expect(JSON.stringify([...f.rows.values()])).not.toContain("sensitive-secret");
    expect(await f.jobs.start(context, { prompt: "private" })).toEqual(job);
    await expect(f.jobs.get({ ...context, sourceInstallationId: "owner-b" }, job.id)).rejects.toThrow("NOT_FOUND");
    await f.jobs.runOne();
    expect(calls).toBe(1);
    expect(await f.jobs.runOne()).toBe(false);
    expect((await f.jobs.get(context, job.id)).state).toBe("succeeded");
    expect(f.settlements).toEqual([{ state: "succeeded", dispatched: true }]);
    await expect(f.jobs.start(context, { prompt: "changed" })).rejects.toThrow("IDEMPOTENCY_CONFLICT");
});
test("revocation before dispatch leaves execution untouched and certifies a known refusal", async () => {
    let calls = 0;
    const f = fixture(async (_job, _signal, dispatch) => {
        await dispatch();
        calls++;
        return {};
    });
    await f.jobs.start(context, {});
    f.revoke();
    await f.jobs.runOne();
    expect(calls).toBe(0);
    expect(f.settlements).toEqual([{ state: "failed", dispatched: false }]);
});
test("a transport failure after dispatch remains uncertain and is never executed again", async () => {
    let calls = 0;
    const f = fixture(async (_job, _signal, dispatch) => {
        await dispatch();
        calls++;
        throw new Error("Lost outcome");
    });
    const job = await f.jobs.start(context, {});
    await f.jobs.runOne();
    expect((await f.jobs.get(context, job.id)).state).toBe("uncertain");
    expect(f.settlements).toEqual([{ state: "uncertain", dispatched: true }]);
    await f.jobs.recover();
    await f.jobs.runOne();
    expect(calls).toBe(1);
});
test("only actual queued work retains host dependencies and the lease survives until terminal persistence", async () => {
    let acquired = 0,
        held = 0;
    const entered = Promise.withResolvers<void>(),
        finish = Promise.withResolvers<void>();
    const f = fixture(
        async (_job, _signal, dispatch) => {
            await dispatch();
            entered.resolve();
            await finish.promise;
            expect(held).toBe(1);
            return { answer: 42 };
        },
        () => {
            acquired++;
            held++;
            return () => {
                held--;
            };
        },
    );
    await f.jobs.runOne();
    expect(acquired).toBe(0);
    await f.jobs.start(context, {});
    expect(held).toBe(0);
    const running = f.jobs.runOne();
    await entered.promise;
    expect(held).toBe(1);
    finish.resolve();
    await running;
    expect(held).toBe(0);
    expect(acquired).toBe(1);
});

test("pre-dispatch diagnostics cannot change persisted outcomes or expose internal error text", async () => {
    for (const error of [new Error("private infrastructure detail"), new SystemJobError("FORBIDDEN")]) {
        let reported = 0;
        const f = fixture(
            async () => {
                throw error;
            },
            undefined,
            (job, reason, dispatched) => {
                reported++;
                expect(Object.keys(job).sort()).toEqual(["id", "kind"]);
                expect(reason).toBe(error);
                expect(dispatched).toBe(false);
                throw new Error("Diagnostic sink unavailable");
            },
        );
        const job = await f.jobs.start(context, {});
        await f.jobs.runOne();
        const result = await f.jobs.get(context, job.id);
        expect(result.state).toBe("failed");
        expect(result.error?.code).toBe(error instanceof SystemJobError ? "FORBIDDEN" : "CORE_UNAVAILABLE");
        expect(JSON.stringify(result)).not.toContain("private infrastructure detail");
        expect(reported).toBe(1);
    }
});

test("trusted adapter diagnostics do not convert an uncertain dispatched outcome to success or replay it", async () => {
    let executions = 0;
    const f = fixture(
        async (_job, _signal, dispatch) => {
            await dispatch();
            executions++;
            throw new Error("Private upstream response");
        },
        undefined,
        undefined,
        (_error, dispatched) => (dispatched ? "INFERENCE_STOPPED_TRANSPORT" : undefined),
    );
    const job = await f.jobs.start(context, {});
    await f.jobs.runOne();
    const value = await f.jobs.get(context, job.id);
    expect(value.state).toBe("uncertain");
    expect(value.error?.code).toBe("INFERENCE_STOPPED_TRANSPORT");
    expect(JSON.stringify(value)).not.toContain("Private upstream response");
    await f.jobs.runOne();
    expect(executions).toBe(1);
    expect(f.settlements).toEqual([{ state: "uncertain", dispatched: true }]);
});

test("a failed diagnostic classifier cannot strand a dispatched job or leak its error", async () => {
    const f = fixture(
        async (_j, _s, dispatch) => {
            await dispatch();
            throw new Error("Unknown result");
        },
        undefined,
        undefined,
        () => {
            throw new Error("Private classifier failure");
        },
    );
    const job = await f.jobs.start(context, {});
    await f.jobs.runOne();
    const result = await f.jobs.get(context, job.id);
    expect(result.state).toBe("uncertain");
    expect(result.error?.code).toBe("OUTCOME_UNCERTAIN");
    expect(JSON.stringify(result)).not.toContain("Private classifier failure");
});

test("durable workers restore their retained trace rather than inheriting the coordinator request", async () => {
    const { currentTraceContext, runWithTraceContext } = await import("@bernouy/logging/tracing");
    const trace = { traceId: crypto.randomUUID(), spanId: crypto.randomUUID(), parentSpanId: crypto.randomUUID() };
    const f = fixture(async (_job, _signal, beforeDispatch) => {
        await beforeDispatch();
        await Promise.resolve();
        return { trace: currentTraceContext() };
    });
    const started = await f.jobs.start({ ...context, trace }, { prompt: "synthetic trace proof" });
    await runWithTraceContext({ traceId: crypto.randomUUID(), spanId: crypto.randomUUID() }, () => f.jobs.runOne());
    const result = await f.jobs.get(context, started.id);
    expect(JSON.parse(result.outputJson!).trace).toEqual({
        traceId: trace.traceId,
        spanId: started.id,
        parentSpanId: trace.spanId,
    });
    expect(f.rows.get(started.id)!.contextJson).not.toContain("sensitive-secret");
});

test("the authoritative job deadline aborts its backend with an identifiable TimeoutError", async () => {
    let reason: string | undefined;
    const f = fixture(async (_job, signal, beforeDispatch) => {
        await beforeDispatch();
        return new Promise((_resolve, reject) =>
            signal.addEventListener(
                "abort",
                () => {
                    reason = signal.reason?.name;
                    reject(signal.reason);
                },
                { once: true },
            ),
        );
    });
    const job = await f.jobs.start(context, { prompt: "fixture" });
    const stored = f.rows.get(job.id)!;
    stored.deadlineAt = new Date(Date.now() + 20).toISOString();
    await f.jobs.runOne();
    expect(reason).toBe("TimeoutError");
    expect(f.rows.get(job.id)?.state).toBe("uncertain");
});

test("queued jobs retain native invocation identity without a reusable delegation", async () => {
    const f = fixture(async () => ({}));
    const witness = { requestId: context.requestId, capabilityId: "runs.create" };
    const delegation = { ticket: "sensitive-ticket" };
    const job = await f.jobs.start(
        {
            ...context,
            delegation,
            sourceInvocation: { ...witness, delegation },
        } as ProviderCapabilityInvocationContext,
        {},
    );
    const stored = f.rows.get(job.id)!.contextJson;
    expect(stored).not.toContain("sensitive-ticket");
    expect(JSON.parse(stored).sourceInvocation).toEqual(witness);
});

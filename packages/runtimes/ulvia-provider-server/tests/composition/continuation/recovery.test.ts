import { reconcileReview } from "../../../src/runtime/instances/composition/execution/agent/state/recovery/review";
import { childId } from "../../../src/runtime/instances/composition/execution/agent/state/identity";
import { expect, test } from "bun:test";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import type { AgentRecord } from "@bernouy/agents";
import type { Job, JobStore } from "@bernouy/system-jobs";
import { reconcileAgentOperation } from "../../../src/runtime/instances/composition/execution/agent/state/recovery/operation";
import { compactReceipt } from "../../../src/runtime/instances/composition/execution/accounting/retention/receipts";
import type { ExecutionBudgets } from "../../../src/runtime/instances/composition/execution/accounting/budgets";
function fixture(kind: "execution" | "model" | "review" = "execution") {
    const checkpoint = newTaskCheckpoint(true);
    checkpoint.steps = 1;
    checkpoint.pending = { kind, id: `${kind}:1` };
    const run = {
        id: crypto.randomUUID(),
        state: "running",
        steps: 1,
        usage: { input: 0, output: 0 },
        usageUncertain: false,
        events: [],
        error: null,
    };
    const record = {
        checkpoint,
        contextJson: JSON.stringify({
            pin: JSON.stringify(["installation", "version", "digest"]),
            context: { invocation: { instanceId: "instance" }, siteId: "site" },
        }),
        conversation: { runs: [run] },
    } as AgentRecord;
    let job: Job | null = {
        id: "receipt",
        owner: '["instance","site","installation"]',
        kind: kind === "execution" ? "sandbox.workspace-executions" : "llm.requests",
        revision: 1,
        state: "succeeded",
        createdAt: "now",
        updatedAt: "now",
        deadlineAt: "later",
        inputDigest: "sha256:input",
        inputJson: JSON.stringify({ code: "changeOnce()" }),
        contextJson: "{}",
        outputJson: JSON.stringify(
            kind === "execution"
                ? { output: "created", error: null }
                : {
                      text: JSON.stringify({ kind: "execute", code: "read()", text: "Inspect", memory: "exact IDs" }),
                      usage: { input: 10, output: 2 },
                  },
        ),
        error: null,
    };
    const reads: string[] = [];
    const store = {
        get: async (owner: string) => {
            reads.push(owner);
            return structuredClone(job);
        },
        replace: async (next: Job, revision: number) => {
            if (job?.revision !== revision) {
                return false;
            }
            job = structuredClone(next);
            return true;
        },
    } as JobStore;
    return {
        record,
        store,
        reads,
        get: () => job!,
        set: (value: Job | null) => {
            job = value;
        },
        reconcile: () => reconcileAgentOperation(record, store, "instance", "site"),
    };
}
test("recovery consumes exact owned execution and model receipts without dispatch", async () => {
    const f = fixture();
    const result = await f.reconcile();
    expect(result?.pending).toBeNull();
    expect(result?.observations).toEqual([
        {
            executionId: "execution:1",
            code: "changeOnce()",
            output: JSON.stringify({ output: "created", error: null }),
        },
    ]);
    expect(f.reads).toEqual(['["instance","site","installation"]']);
    const model = fixture("model"),
        state = await model.reconcile();
    expect(state?.usage).toEqual({ input: 10, output: 2 });
    expect(state?.version === 2 && state.memory).toBe("exact IDs");
    expect(state?.version === 2 && state.nextDecision?.kind).toBe("execute");
});
test("live executions remain pending and terminal missing results become verification observations without replay", async () => {
    for (const state of ["running", "queued"] as const) {
        const f = fixture();
        f.set({ ...f.get(), state });
        const recovered = await f.reconcile();
        expect(recovered?.status).toBe("running");
        expect(recovered?.pending?.kind).toBe("execution");
        expect(recovered?.observations).toEqual([]);
    }
    for (const state of ["uncertain", "cancelled"] as const) {
        const f = fixture();
        f.set({ ...f.get(), state });
        const recovered = await f.reconcile();
        expect(recovered?.pending).toBeNull();
        expect(recovered?.status).toBe("paused");
        expect(recovered?.version === 2 && recovered.nextDecision).toBeNull();
        expect(recovered?.observations.at(-1)).toMatchObject({ code: "changeOnce()", executionId: "execution:1" });
        expect(JSON.parse((recovered?.observations.at(-1) as { output: string }).output)).toMatchObject({
            outcome: "unconfirmed",
            operationState: state,
        });
    }
    const absent = fixture();
    absent.set(null);
    expect(await absent.reconcile()).toBeNull();
    if (absent.record.checkpoint?.version !== 2) {
        throw new Error("Durable checkpoint required");
    }
    absent.record.checkpoint.nextDecision = { kind: "execute", code: "changeOnce()", text: "Change" };
    const missing = await absent.reconcile();
    expect(missing?.pending).toBeNull();
    expect(missing?.version === 2 && missing.nextDecision).toBeNull();
    expect(missing?.observations.at(-1)).toMatchObject({ code: "changeOnce()", executionId: "execution:1" });
    expect(JSON.parse((missing?.observations.at(-1) as { output: string }).output)).toMatchObject({
        outcome: "unconfirmed",
        operationState: "receipt-missing",
    });
    const expired = fixture();
    expired.set({ ...expired.get(), outputJson: '{"retained":false}' });
    expect((await expired.reconcile())?.observations.at(-1)).toHaveProperty("output");
    const foreign = fixture();
    await expect(reconcileAgentOperation(foreign.record, foreign.store, "other", "site")).rejects.toThrow("Foreign");
    expect(foreign.reads).toEqual([]);
});
test("review reconciliation retains accepted outcome and predispatch failure becomes a correction note", async () => {
    const f = fixture("review");
    if (f.record.checkpoint?.version !== 2) {
        throw new Error("Durable checkpoint required");
    }
    f.record.checkpoint.nextDecision = { kind: "finish", outcome: "completed", text: "Verified" };
    f.set({
        ...f.get(),
        outputJson: JSON.stringify({
            text: JSON.stringify({ accepted: true, reason: "Read back" }),
            usage: { input: 1, output: 1 },
        }),
    });
    expect((await f.reconcile())?.result).toEqual({ outcome: "completed", text: "Verified" });
    const refused = fixture();
    refused.set({ ...refused.get(), state: "failed" });
    expect(JSON.parse(((await refused.reconcile())?.observations[0] as { output: string }).output)).toHaveProperty(
        "outcome",
        "refused-before-dispatch",
    );
});
test("receipt compaction preserves immutable request identity and refuses to compact uncertain work", async () => {
    const f = fixture(),
        original = f.get(),
        calls: unknown[] = [];
    const budgets = {
        retainReceipt: async (...args: unknown[]) => {
            calls.push(args);
        },
        compacted: async (...args: unknown[]) => {
            calls.push(args);
        },
    } as unknown as ExecutionBudgets;
    await compactReceipt(f.store, budgets, original.owner, original.id, "run");
    expect(f.get().inputDigest).toBe(original.inputDigest);
    expect(JSON.parse(f.get().outputJson!)).toHaveProperty("retained", false);
    expect(Buffer.byteLength(JSON.stringify(f.get()))).toBeLessThan(4096);
    await compactReceipt(f.store, budgets, original.owner, original.id, "run");
    expect(f.get().revision).toBe(2);
    f.set({ ...original, state: "uncertain" });
    calls.length = 0;
    await compactReceipt(f.store, budgets, original.owner, original.id, "run");
    expect(f.get()).toEqual({ ...original, state: "uncertain" });
    expect(calls).toEqual([]);
});

test("recovery removes only the exact trusted SDK preamble and preserves the original user proposal", async () => {
    const { workspaceExecutionCode } = await import(
        "../../../src/runtime/instances/composition/execution/agent/media/executionCode"
    );
    const f = fixture();
    f.set({ ...f.get(), inputJson: JSON.stringify({ code: workspaceExecutionCode("changeOnce()") }) });
    const state = await f.reconcile();
    expect(state?.observations.at(-1)).toMatchObject({ code: "changeOnce()", executionId: "execution:1" });
});

test("missing command receipts protect only the exact intent and retain the original idempotency key", async () => {
    const { AgentCommandAttempts } = await import(
        "../../../src/runtime/instances/composition/execution/agent/state/recovery/attempts"
    );
    const attempts = new AgentCommandAttempts();
    const intent = { contractId: "example/tools", version: "1.0.0", capabilityId: "write", input: { a: 1, b: 2 } };
    const first = attempts.begin(intent, "original-key");
    expect(attempts.begin({ ...intent, input: { b: 2, a: 1 } }, "new-key").key).toBe("original-key");
    const independent = attempts.begin({ ...intent, input: { id: "another-resource" } });
    expect(() => attempts.begin({ ...intent, input: { id: "another-resource" } })).toThrow("not dispatched again");
    attempts.confirm(independent);
    expect(attempts.list()).toHaveLength(1);
    expect(JSON.stringify(attempts.list())).not.toContain("original-key");
    attempts.confirm(first);
    for (let index = 0; index < 150; index++) {
        attempts.confirm(attempts.begin(intent, `confirmed-${index}`));
    }
    expect(attempts.list()).toEqual([]);
    const natural = attempts.begin(intent, undefined, true);
    expect(attempts.begin(intent, undefined, true)).toBe(natural);
    attempts.confirm(natural);
    for (let index = 0; index < 128; index++) {
        attempts.begin({ ...intent, input: { index } });
    }
    expect(() => attempts.begin(intent)).toThrow("reads remain available");
});

test("a rejected later submission cannot erase an earlier lost command receipt", async () => {
    const { AgentCommandAttempts } = await import(
        "../../../src/runtime/instances/composition/execution/agent/state/recovery/attempts"
    );
    const attempts = new AgentCommandAttempts();
    const intent = { contractId: "example/tools", version: "1.0.0", capabilityId: "write", input: {} };
    const original = attempts.begin(intent, "original");
    const retry = attempts.begin(intent, "replacement");
    attempts.refusedBeforeDispatch(retry);
    expect(attempts.list()).toHaveLength(1);
    expect(attempts.begin(intent, "third").key).toBe("original");
    attempts.confirm(original);
    const refused = attempts.begin(intent, "new");
    attempts.refusedBeforeDispatch(refused);
    expect(attempts.list()).toEqual([]);
});

test("only a confirmed local review timeout allows a fresh review without replaying the task", async () => {
    const f = fixture("review"),
        job = f.get(),
        checkpoint = f.record.checkpoint!;
    if (checkpoint.version !== 2) {
        throw new Error("Expected durable checkpoint");
    }
    checkpoint.nextDecision = { kind: "finish", text: "Done", outcome: "completed" };
    checkpoint.usageUncertain = true;
    job.state = "uncertain";
    job.id = childId(f.record.conversation.runs[0]!.id, "review:1");
    job.updatedAt = new Date(Date.now() - 60000).toISOString();
    const recover = () => reconcileReview(f.record, f.store, "instance", "site");
    expect(await recover()).toBeNull();
    job.error = { code: "INFERENCE_STOPPED_TIMEOUT", message: "Timeout" };
    const next = await recover();
    expect(next).toMatchObject({
        pending: null,
        usageUncertain: false,
        nextDecision: checkpoint.nextDecision,
        steps: 2,
        status: "paused",
    });
    expect(next?.usage).toEqual({ input: 512000, output: 32768 });
    f.record.conversation.runs[0]!.state = "cancelled";
    expect(await recover()).toMatchObject({ pending: null, nextDecision: null, usageUncertain: false });
    job.state = "succeeded";
    job.outputJson = JSON.stringify({ usage: { input: -1, output: 0 } });
    expect(await recover()).toBeNull();
    job.outputJson = JSON.stringify({ usage: { input: 7, output: 2 } });
    const owner = job.owner;
    job.owner = "foreign";
    expect(await recover()).toBeNull();
    job.owner = owner;
    expect(await recover()).toMatchObject({ pending: null, nextDecision: null, usageUncertain: false });
    job.id = crypto.randomUUID();
    expect(await recover()).toBeNull();
});

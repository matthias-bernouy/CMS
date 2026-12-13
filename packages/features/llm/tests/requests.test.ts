import { expect, test } from "bun:test";
import { LanguageModels } from "@bernouy/llm";
import type { Job, JobStore } from "@bernouy/system-jobs";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
const context: ProviderCapabilityInvocationContext = {
    siteId: "site-a",
    providerId: "provider",
    requestId: "request",
    contractVersion: "1.0.0",
    sourceInstallationId: "owner-a",
    idempotencyKey: "inference-key",
};
test("LLM rejects unsafe schemas before admission, isolates jobs and checks revocation before inference", async () => {
    const rows = new Map<string, Job>();
    let allowed = true,
        calls = 0,
        admissions = 0;
    const store: JobStore = {
        async get(owner, id) {
            const row = rows.get(id);
            return row?.owner === owner ? structuredClone(row) : null;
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
                [...rows.values()].find((row) => row.kind === kind && row.state === "queued") ?? null,
            );
        },
        async replace(job, revision) {
            if (rows.get(job.id)?.revision !== revision) {
                return false;
            }
            rows.set(job.id, structuredClone(job));
            return true;
        },
        async interrupted() {
            return [];
        },
    };
    const current = async (ctx: ProviderCapabilityInvocationContext) => {
        if (!allowed || ctx.siteId !== context.siteId || !ctx.sourceInstallationId) {
            throw new Error("Forbidden");
        }
    };
    const llm = new LanguageModels(
        {
            current,
            owner: async (ctx) => {
                await current(ctx);
                return ctx.sourceInstallationId!;
            },
        },
        {
            async models() {
                return [
                    {
                        ref: "model",
                        name: "Configured model",
                        ready: true,
                        reason: null,
                        structured: true,
                        images: false,
                    },
                ];
            },
            async complete(_input, _signal, dispatch) {
                await dispatch();
                calls++;
                return { text: '{"answer":42}', usage: { input: 10, output: 2 }, costMicrounits: null };
            },
        },
        {
            store,
            maximumSeconds: 30,
            now: Date.now,
            admit: async () => {
                admissions++;
            },
        },
    );
    const input = {
        requestId: crypto.randomUUID(),
        modelRef: "model",
        prompt: "Private prompt",
        responseSchemaJson: '{"type":"object"}',
    };
    for (const responseSchemaJson of [
        '{"$ref":"https://untrusted.example/schema"}',
        '{"pattern":"(a+)+"}',
        "[]",
        "invalid",
    ]) {
        await expect(llm.create(context, { ...input, responseSchemaJson })).rejects.toThrow("INVALID_INPUT");
    }
    expect(rows.size).toBe(0);
    expect(admissions).toBe(0);
    const job = await llm.create(context, input);
    expect(await llm.create(context, input)).toEqual(job);
    await expect(llm.get({ ...context, sourceInstallationId: "owner-b" }, job.id)).rejects.toThrow("NOT_FOUND");
    await expect(llm.get({ ...context, siteId: "site-b" }, job.id)).rejects.toThrow("Forbidden");
    allowed = false;
    await llm.jobs.runOne();
    allowed = true;
    expect(calls).toBe(0);
    expect((await llm.get(context, job.id)).state).toBe("failed");
    const success = await llm.create(
        { ...context, idempotencyKey: "next-key" },
        { ...input, requestId: crypto.randomUUID() },
    );
    await llm.jobs.runOne();
    await llm.jobs.runOne();
    const result = await llm.get(context, success.id);
    expect(result.state).toBe("succeeded");
    expect(calls).toBe(1);
    expect(JSON.parse(result.outputJson!).usage).toEqual({ input: 10, output: 2 });
    expect(result).not.toHaveProperty("contextJson");
    expect(result).not.toHaveProperty("inputJson");
});

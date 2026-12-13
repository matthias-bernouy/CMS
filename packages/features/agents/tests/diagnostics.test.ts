import { diagnosticsCapabilities } from "../src/diagnostics/feature";
import { expect, test } from "bun:test";
import { AgentDiagnostics } from "@bernouy/agents/diagnostics";
import type { DiagnosticsStore, ExportManifest, Feedback } from "@bernouy/agents/diagnostics";
import type { AgentConversation } from "@bernouy/agents";
import { context } from "./fixture";
function fixture() {
    const conversation: AgentConversation = {
        id: crypto.randomUUID(),
        title: "Private",
        revision: 2,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [],
        runs: [
            {
                id: crypto.randomUUID(),
                state: "uncertain",
                steps: 1,
                usage: { input: 1, output: 1 },
                usageUncertain: false,
                error: "Inspect first",
                events: [],
            },
        ],
    };
    const exports = new Map<string, ExportManifest>(),
        feedbacks: Feedback[] = [];
    let allowed = true,
        through = 10;
    const store: DiagnosticsStore = {
        feedback: async () => ({ items: feedbacks, nextCursor: null }),
        list: async () => ({ items: [], through, gaps: 0, baselineCaptured: true, nextCursor: null }),
        part: async () => null,
        saveFeedback: async (_owner, value) => {
            feedbacks.push(value);
            return value;
        },
        saveExport: async (_owner, value) => {
            exports.set(value.id, value);
            return value;
        },
        export: async (_owner, _conversation, id) => exports.get(id) ?? null,
    };
    const service = new AgentDiagnostics(store, {
        owned: async (ctx, id) => {
            if (
                !allowed ||
                ctx.subjectId !== context.subjectId ||
                ctx.siteId !== context.siteId ||
                id !== conversation.id
            ) {
                throw new Error("FORBIDDEN");
            }
            return { owner: "owner", conversation: structuredClone(conversation) };
        },
    });
    return {
        service,
        conversation,
        exports,
        feedbacks,
        revoke: () => {
            allowed = false;
        },
        advance: () => {
            through++;
            conversation.revision++;
        },
    };
}
test("diagnostic export freezes its cutoff; retries do not resume an uncertain task", async () => {
    const f = fixture(),
        id = crypto.randomUUID();
    const input = { id, conversationId: f.conversation.id, expectedRevision: 2 };
    const manifest = await f.service.createExport(context, input);
    expect(manifest).toMatchObject({ through: 10, conversationRevision: 2, coverage: "captured" });
    f.advance();
    expect(await f.service.createExport(context, input)).toEqual(manifest);
    expect((await f.service.getExport(context, { id, conversationId: f.conversation.id })).through).toBe(10);
    expect(f.conversation.runs[0]!.state).toBe("uncertain");
    await expect(f.service.createExport(context, { ...input, id: crypto.randomUUID() })).rejects.toThrow(
        "REVISION_CONFLICT",
    );
});
test("revoked, foreign-user and cross-instance reads cannot use an export UUID", async () => {
    const f = fixture(),
        input = { id: crypto.randomUUID(), conversationId: f.conversation.id, expectedRevision: 2 };
    await f.service.createExport(context, input);
    for (const actor of [
        { ...context, subjectId: "other" },
        { ...context, siteId: "foreign" },
    ]) {
        await expect(f.service.getExport(actor, input)).rejects.toThrow("FORBIDDEN");
    }
    f.revoke();
    await expect(f.service.getExport(context, input)).rejects.toThrow("FORBIDDEN");
});
test("feedback validates revision and exact run without changing state", async () => {
    const f = fixture(),
        input = {
            id: crypto.randomUUID(),
            conversationId: f.conversation.id,
            runId: f.conversation.runs[0]!.id,
            observedRevision: 2,
            rating: "failure" as const,
            comment: "Stopped on refused publication",
            expected: "Report the refusal and continue independent work",
        };
    await expect(f.service.feedback(context, { ...input, observedRevision: 3 })).rejects.toThrow("REVISION_CONFLICT");
    await expect(f.service.feedback(context, { ...input, runId: crypto.randomUUID() })).rejects.toThrow("NOT_FOUND");
    expect(f.feedbacks).toHaveLength(0);
    f.advance();
    await f.service.feedback(context, input);
    expect(f.feedbacks).toHaveLength(1);
    expect(f.conversation.revision).toBe(3);
    expect(f.conversation.runs[0]!.state).toBe("uncertain");
});

test("keyed diagnostic commands return compact receipts while reads retain complete payloads", async () => {
    const f = fixture();
    f.conversation.messages.push(
        { role: "user", text: "u".repeat(8000) },
        { role: "assistant", text: "a".repeat(12000) },
    );
    const execute = async (id: string, input: unknown) => {
        const capability = diagnosticsCapabilities.find((item) => item.id === id)!;
        const result = await capability.execute!({ context, services: { diagnostics: f.service }, input } as never);
        return capability.output.parse(result);
    };
    const input = { id: crypto.randomUUID(), conversationId: f.conversation.id, expectedRevision: 2 };
    const receipt = await execute("exports.create", input);
    expect(Buffer.byteLength(JSON.stringify(receipt))).toBeLessThan(1024);
    expect(receipt).not.toHaveProperty("conversationJson");
    const manifest = await f.service.getExport(context, input);
    expect(manifest.conversationJson.length).toBeGreaterThan(16000);
    const feedback = await execute("feedback.create", {
        id: crypto.randomUUID(),
        conversationId: f.conversation.id,
        runId: f.conversation.runs[0]!.id,
        observedRevision: 2,
        rating: "failure",
        comment: "c".repeat(8000),
        expected: "e".repeat(8000),
    });
    expect(Buffer.byteLength(JSON.stringify(feedback))).toBeLessThan(1024);
    expect(f.feedbacks[0]!.comment.length).toBe(8000);
});

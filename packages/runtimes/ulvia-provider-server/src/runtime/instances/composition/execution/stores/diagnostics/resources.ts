import { resourceLimitsSchema } from "./state";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import { AgentError } from "@bernouy/agents";
import type { Feedback, ExportManifest } from "@bernouy/agents/diagnostics";
import { PrivateRecords } from "../private";
import { redactEvidence } from "./redact";
type FeedbackIndex = { scope: string; owner: string; conversationId: string; id: string };
export class DiagnosticResources {
    private readonly feedbacks;
    private readonly exports;
    private readonly index;
    private readonly limits;
    constructor(
        db: Db,
        crypto: FieldCrypto,
        private readonly scope: string,
        private readonly captured: (owner: string, input: Feedback) => Promise<void>,
        private readonly allocated: (owner: string, conversationId: string) => Promise<void>,
    ) {
        this.feedbacks = new PrivateRecords<Feedback>(db, "agent_feedback", scope, crypto, 131072);
        this.exports = new PrivateRecords<ExportManifest>(db, "agent_exports", scope, crypto, 4 * 1024 ** 2);
        this.index = db.collection<FeedbackIndex>("agent_feedback_index");
        this.limits = db.collection<{
            scope: string;
            owner: string;
            conversationId: string;
            bytes: number;
            feedback: number;
            exports: number;
        }>("agent_diagnostic_resource_limits");
    }
    async init() {
        await Promise.all([
            this.feedbacks.init(),
            this.exports.init(),
            this.limits.createIndex({ scope: 1, owner: 1, conversationId: 1 }, { unique: true }),
            this.index.createIndex({ scope: 1, owner: 1, conversationId: 1, id: 1 }, { unique: true }),
        ]);
    }
    private async reserve(owner: string, conversationId: string, kind: "feedback" | "exports", value: unknown) {
        await this.allocated(owner, conversationId);
        const where = { scope: this.scope, owner, conversationId },
            bytes = Buffer.byteLength(JSON.stringify(value)) + 1024;
        await this.limits.updateOne(
            where,
            { $setOnInsert: { ...where, bytes: 0, feedback: 0, exports: 0 } },
            { upsert: true },
        );
        resourceLimitsSchema.parse(await this.limits.findOne(where));
        const saved = await this.limits.findOneAndUpdate(
            { ...where, bytes: { $lte: 8 * 1024 ** 2 - bytes }, [kind]: { $lt: kind === "feedback" ? 512 : 128 } },
            { $inc: { bytes, [kind]: 1 } },
            { returnDocument: "after" },
        );
        if (!saved) {
            throw new AgentError("QUOTA_EXCEEDED", "Diagnostic resource allocation exhausted");
        }
    }
    async feedback(owner: string, conversationId: string, cursor?: string, limit = 30) {
        const rows = await this.index
            .find(
                { scope: this.scope, owner, conversationId, ...(cursor ? { id: { $gt: cursor } } : {}) },
                { maxTimeMS: 5000 },
            )
            .sort({ id: 1 })
            .limit(limit + 1)
            .toArray();
        const items = await Promise.all(
            rows.slice(0, limit).map(async (row) => {
                const value = await this.feedbacks.get(owner, row.id);
                if (!value || value.conversationId !== conversationId) {
                    throw new Error("Feedback binding mismatch");
                }
                return value;
            }),
        );
        return { items, nextCursor: rows.length > limit ? items.at(-1)!.id : null };
    }
    async saveFeedback(owner: string, input: Feedback) {
        let clean = redactEvidence(input).value as Feedback;
        if (!(await this.feedbacks.get(owner, input.id))) {
            await this.reserve(owner, input.conversationId, "feedback", clean);
        }
        if (!(await this.feedbacks.insert(owner, input.id, 1, clean))) {
            const previous = await this.feedbacks.get(owner, input.id);
            if (!previous || JSON.stringify({ ...previous, createdAt: input.createdAt }) !== JSON.stringify(clean)) {
                throw new AgentError("REVISION_CONFLICT");
            }
            clean = previous;
        }
        await this.index.updateOne(
            { scope: this.scope, owner, conversationId: input.conversationId, id: input.id },
            { $setOnInsert: { scope: this.scope, owner, conversationId: input.conversationId, id: input.id } },
            { upsert: true },
        );
        await this.captured(owner, clean);
        return clean;
    }
    async saveExport(owner: string, input: ExportManifest) {
        const clean = {
            ...input,
            conversationJson: JSON.stringify(redactEvidence(JSON.parse(input.conversationJson)).value),
        };
        if (!(await this.exports.get(owner, input.id))) {
            await this.reserve(owner, input.conversationId, "exports", clean);
        }
        if (!(await this.exports.insert(owner, input.id, 1, clean))) {
            const previous = await this.export(owner, input.conversationId, input.id);
            if (!previous) {
                throw new AgentError("REVISION_CONFLICT");
            }
            return previous;
        }
        return clean;
    }
    async export(owner: string, conversationId: string, id: string) {
        const value = await this.exports.get(owner, id);
        return value?.conversationId === conversationId ? value : null;
    }
}

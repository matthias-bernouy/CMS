import { AgentError } from "../core/errors";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type {
    DiagnosticsStore,
    DiagnosticsAuthority,
    EvidencePageInput,
    EvidencePartInput,
    FeedbackInput,
    ExportInput,
} from "./interfaces";
/** Exports bind a fixed evidence watermark; concurrent execution never changes their manifest. */
export class AgentDiagnostics {
    constructor(
        private readonly store: DiagnosticsStore,
        private readonly authority: DiagnosticsAuthority,
        private readonly now = () => new Date().toISOString(),
    ) {}
    async list(context: ProviderCapabilityInvocationContext, input: EvidencePageInput) {
        const { owner } = await this.authority.owned(context, input.conversationId);
        const result = await this.store.list(owner, input);
        await this.authority.owned(context, input.conversationId);
        return result;
    }
    async part(context: ProviderCapabilityInvocationContext, input: EvidencePartInput) {
        const { owner } = await this.authority.owned(context, input.conversationId);
        const value = await this.store.part(owner, input);
        await this.authority.owned(context, input.conversationId);
        if (!value) {
            throw new AgentError("NOT_FOUND");
        }
        return value;
    }
    async feedbacks(
        context: ProviderCapabilityInvocationContext,
        input: { conversationId: string; cursor?: string; limit?: number },
    ) {
        const { owner } = await this.authority.owned(context, input.conversationId);
        const result = await this.store.feedback(owner, input.conversationId, input.cursor, input.limit);
        await this.authority.owned(context, input.conversationId);
        return result;
    }
    async feedback(context: ProviderCapabilityInvocationContext, input: FeedbackInput) {
        const { owner, conversation } = await this.authority.owned(context, input.conversationId);
        if (conversation.revision < input.observedRevision) {
            throw new AgentError("REVISION_CONFLICT");
        }
        if (!conversation.runs.some((run) => run.id === input.runId)) {
            throw new AgentError("NOT_FOUND");
        }
        return this.store.saveFeedback(owner, { ...input, createdAt: this.now() });
    }
    async createExport(context: ProviderCapabilityInvocationContext, input: ExportInput) {
        const { owner, conversation } = await this.authority.owned(context, input.conversationId);
        const existing = await this.store.export(owner, input.conversationId, input.id);
        if (existing) {
            if (existing.conversationRevision !== input.expectedRevision) {
                throw new AgentError("REVISION_CONFLICT");
            }
            return existing;
        }
        if (conversation.revision !== input.expectedRevision) {
            throw new AgentError("REVISION_CONFLICT");
        }
        const head = await this.store.list(owner, { conversationId: input.conversationId, limit: 1 });
        const checked = await this.authority.owned(context, input.conversationId);
        if (checked.conversation.revision !== conversation.revision) {
            throw new AgentError("REVISION_CONFLICT");
        }
        return this.store.saveExport(owner, {
            id: input.id,
            conversationId: conversation.id,
            conversationRevision: conversation.revision,
            createdAt: this.now(),
            through: head.through,
            gaps: head.gaps,
            coverage: head.gaps || !head.through || !head.baselineCaptured ? "partial" : "captured",
            conversationJson: JSON.stringify(conversation),
        });
    }
    async getExport(context: ProviderCapabilityInvocationContext, input: { conversationId: string; id: string }) {
        const { owner } = await this.authority.owned(context, input.conversationId);
        const value = await this.store.export(owner, input.conversationId, input.id);
        await this.authority.owned(context, input.conversationId);
        if (!value) {
            throw new AgentError("NOT_FOUND");
        }
        return value;
    }
}
export type * from "./interfaces";

export { evidence as evidenceSchema } from "./schemas";

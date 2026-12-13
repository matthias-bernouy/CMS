import type { z } from "@bernouy/ulvia-sdk";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { AgentConversation } from "../interfaces/Agents";
import type {
    evidence,
    pageInput,
    page,
    partInput,
    part,
    feedbackInput,
    feedback,
    exportInput,
    exportManifest,
} from "./schemas";
export type Evidence = z.infer<typeof evidence>;
export type EvidencePage = z.infer<typeof page>;
export type EvidencePageInput = z.infer<typeof pageInput>;
export type EvidencePartInput = z.infer<typeof partInput>;
export type EvidencePart = z.infer<typeof part>;
export type FeedbackInput = z.infer<typeof feedbackInput>;
export type Feedback = z.infer<typeof feedback>;
export type ExportInput = z.infer<typeof exportInput>;
export type ExportManifest = z.infer<typeof exportManifest>;
export interface DiagnosticsStore {
    feedback(
        owner: string,
        conversationId: string,
        cursor?: string,
        limit?: number,
    ): Promise<{ items: Feedback[]; nextCursor: string | null }>;
    list(owner: string, input: EvidencePageInput): Promise<EvidencePage>;
    part(owner: string, input: EvidencePartInput): Promise<EvidencePart | null>;
    saveFeedback(owner: string, input: Feedback): Promise<Feedback>;
    saveExport(owner: string, manifest: ExportManifest): Promise<ExportManifest>;
    export(owner: string, conversationId: string, id: string): Promise<ExportManifest | null>;
}
export interface DiagnosticsAuthority {
    owned(
        context: ProviderCapabilityInvocationContext,
        conversationId: string,
    ): Promise<{ owner: string; conversation: AgentConversation }>;
}
export interface DiagnosticsServices {
    diagnostics?: {
        feedbacks(
            context: ProviderCapabilityInvocationContext,
            input: { conversationId: string; cursor?: string; limit?: number },
        ): Promise<{ items: Feedback[]; nextCursor: string | null }>;
        list(context: ProviderCapabilityInvocationContext, input: EvidencePageInput): Promise<EvidencePage>;
        part(context: ProviderCapabilityInvocationContext, input: EvidencePartInput): Promise<EvidencePart>;
        feedback(context: ProviderCapabilityInvocationContext, input: FeedbackInput): Promise<Feedback>;
        createExport(context: ProviderCapabilityInvocationContext, input: ExportInput): Promise<ExportManifest>;
        getExport(
            context: ProviderCapabilityInvocationContext,
            input: { conversationId: string; id: string },
        ): Promise<ExportManifest>;
    };
}

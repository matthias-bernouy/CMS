import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { SystemJobs } from "@bernouy/system-jobs";
export type Model = {
    ref: string;
    name: string;
    ready: boolean;
    reason: string | null;
    structured: boolean;
    images: boolean;
};
export type Inference = {
    requestId: string;
    modelRef: string;
    prompt: string;
    responseSchemaJson: string;
    imageIds?: string[];
};
export type ModelImage = { id: string; mediaType: "image/png"; bytes: Uint8Array };
export type MediaRecord = { id: string; digest: string; sizeBytes: number; base64: string | null };
export interface ModelMediaStore {
    get(owner: string, id: string): Promise<MediaRecord | null>;
    put(owner: string, record: MediaRecord): Promise<boolean>;
    remove(owner: string, record: MediaRecord): Promise<void>;
}
export type InferenceOutput = { text: string; usage: { input: number; output: number }; costMicrounits: number | null };
export interface InferenceBackend {
    models(): Promise<readonly Model[]>;
    complete(
        input: Inference,
        signal: AbortSignal,
        beforeDispatch: () => Promise<void>,
        images?: readonly ModelImage[],
    ): Promise<InferenceOutput>;
}
export interface LlmServices {
    llm: {
        authorize(context: ProviderCapabilityInvocationContext): Promise<void>;
        models(context: ProviderCapabilityInvocationContext): Promise<{ items: Model[] }>;
        create(context: ProviderCapabilityInvocationContext, input: Inference): ReturnType<SystemJobs["start"]>;
        upload(context: ProviderCapabilityInvocationContext, id: string): Promise<Omit<MediaRecord, "base64">>;
        removeMedia(context: ProviderCapabilityInvocationContext, id: string): Promise<{ deleted: true }>;
        get(context: ProviderCapabilityInvocationContext, id: string): ReturnType<SystemJobs["get"]>;
    };
}

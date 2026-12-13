import { ModelMedia } from "./media";
import { SystemJobs, SystemJobError } from "@bernouy/system-jobs";
import type { JobAuthority, JobOptions } from "@bernouy/system-jobs";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { Inference, InferenceBackend, LlmServices, ModelMediaStore } from "../interfaces/Llm";
type Api = LlmServices["llm"];
/** Inference never executes tools or exposes upstream credentials. */
export class LanguageModels implements Api {
    readonly jobs: SystemJobs;
    private readonly media?: ModelMedia;
    constructor(
        private readonly authority: JobAuthority,
        private readonly backend: InferenceBackend,
        jobs: Omit<JobOptions, "execute" | "authority" | "kind">,
        media?: ModelMediaStore,
    ) {
        this.media = media ? new ModelMedia(authority, media) : undefined;
        this.jobs = new SystemJobs({
            ...jobs,
            kind: "llm.requests",
            authority,
            execute: async (job, signal, beforeDispatch) => {
                const input: Inference = JSON.parse(job.inputJson);
                const models = await backend.models();
                if (
                    !models.some(
                        (model) =>
                            model.ref === input.modelRef && model.ready && (!input.imageIds?.length || model.images),
                    )
                ) {
                    throw new SystemJobError("CORE_UNAVAILABLE");
                }
                const ids = input.imageIds ?? [];
                if (ids.length && !this.media) {
                    throw new SystemJobError("CORE_UNAVAILABLE");
                }
                const images = ids.length ? await this.media!.images(JSON.parse(job.contextJson), ids) : [];
                return backend.complete(input, signal, beforeDispatch, images);
            },
        });
    }
    async authorize(context: ProviderCapabilityInvocationContext): Promise<void> {
        await this.authority.owner(context);
    }
    async models(context: ProviderCapabilityInvocationContext) {
        await this.authority.owner(context);
        const items = await this.backend.models();
        await this.authority.current(context);
        return { items: [...items] };
    }
    async create(context: ProviderCapabilityInvocationContext, input: Inference) {
        await this.authority.owner(context);
        let schema: unknown;
        try {
            schema = JSON.parse(input.responseSchemaJson);
        } catch {
            throw new SystemJobError("INVALID_INPUT");
        }
        let nodes = 0;
        const inspect = (value: unknown, depth: number) => {
            if (depth > 32 || ++nodes > 4096) {
                throw new SystemJobError("INVALID_INPUT");
            }
            if (value && typeof value === "object") {
                for (const [key, child] of Object.entries(value)) {
                    if (["$ref", "$dynamicRef", "$id", "pattern", "patternProperties"].includes(key)) {
                        throw new SystemJobError("INVALID_INPUT");
                    }
                    inspect(child, depth + 1);
                }
            }
        };
        inspect(schema, 0);
        if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
            throw new SystemJobError("INVALID_INPUT");
        }
        return this.jobs.start(context, input, input.requestId);
    }
    upload(context: ProviderCapabilityInvocationContext, id: string) {
        if (!this.media) {
            throw new SystemJobError("CORE_UNAVAILABLE");
        }
        return this.media.upload(context, id);
    }
    removeMedia(context: ProviderCapabilityInvocationContext, id: string) {
        if (!this.media) {
            throw new SystemJobError("CORE_UNAVAILABLE");
        }
        return this.media.remove(context, id);
    }
    get(context: ProviderCapabilityInvocationContext, id: string) {
        return this.jobs.get(context, id);
    }
}

import type { Inference, InferenceBackend, Model, ModelImage } from "@bernouy/llm";
import { join } from "node:path";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { structuredCompletion } from "./codex";
import type { CodexDiagnostic } from "./codexResult";
export type ModelProfile = { ref: string; name: string; model: string; maximumOutputTokens: number } & (
    | { kind: "codex-development"; directory: string }
    | { kind: "chat-completions"; endpoint: string; credentialRef: string; images?: boolean }
);
/** Endpoint, model name and credentials are selected by the operator, never by model output. */
export class ConfiguredModels implements InferenceBackend {
    constructor(
        private readonly profiles: readonly ModelProfile[],
        private readonly secret: (ref: string) => Promise<string | null | undefined>,
        private readonly request: (url: URL, init: RequestInit) => Promise<Response> = fetch,
        private readonly diagnostic: (details: CodexDiagnostic & { modelRequestId: string }) => void = () => {},
    ) {}
    async models(): Promise<readonly Model[]> {
        return Promise.all(
            this.profiles.map(async (profile) => ({
                ref: profile.ref,
                name: profile.name,
                ready: profile.kind === "codex-development" || Boolean(await this.secret(profile.credentialRef)),
                reason:
                    profile.kind === "codex-development" ? "Development adapter; monetary billing is unknown." : null,
                structured: true,
                images: profile.kind === "codex-development" || profile.images === true,
            })),
        );
    }
    async complete(
        input: Inference,
        signal: AbortSignal,
        beforeDispatch: () => Promise<void>,
        images: readonly ModelImage[] = [],
    ) {
        const profile = this.profiles.find((model) => model.ref === input.modelRef);
        if (!profile) {
            throw new Error("Model profile unavailable");
        }
        if (images.length > 4 || images.some((image) => image.bytes.byteLength > 4194304)) {
            throw new Error("Model image limit exceeded");
        }
        if (images.length && profile.kind !== "codex-development" && !profile.images) {
            throw new Error("Model does not accept images");
        }
        if (profile.kind === "codex-development") {
            await mkdir(join(profile.directory, "model"), { recursive: true, mode: 0o700 });
            const temporary = await mkdtemp(join(profile.directory, "inference-"));
            const schema = join(temporary, "response.schema.json");
            const imageFiles: string[] = [];
            try {
                await writeFile(schema, input.responseSchemaJson, { mode: 0o600, flag: "wx" });
                for (const [index, image] of images.entries()) {
                    const file = join(temporary, `${index}.png`);
                    imageFiles.push(file);
                    await writeFile(file, image.bytes, { mode: 0o600, flag: "wx" });
                }
                await beforeDispatch();
                const result = await structuredCompletion(
                    { root: profile.directory, model: profile.model },
                    input.prompt,
                    signal,
                    schema,
                    imageFiles,
                    (details) => this.diagnostic({ ...details, modelRequestId: input.requestId }),
                );
                return { text: JSON.stringify(result.value), usage: result.usage, costMicrounits: null };
            } finally {
                await rm(temporary, { recursive: true, force: true });
            }
        }
        const credential = await this.secret(profile.credentialRef);
        const endpoint = new URL(profile.endpoint);
        if (!credential || endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash) {
            throw new Error("Model profile unavailable");
        }
        await beforeDispatch();
        const response = await this.request(endpoint, {
            method: "POST",
            redirect: "error",
            signal,
            headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" },
            body: JSON.stringify({
                model: profile.model,
                messages: [
                    {
                        role: "user",
                        content: images.length
                            ? [
                                  { type: "text", text: input.prompt },
                                  ...images.map((image) => ({
                                      type: "image_url",
                                      image_url: {
                                          url: `data:image/png;base64,${Buffer.from(image.bytes).toString("base64")}`,
                                      },
                                  })),
                              ]
                            : input.prompt,
                    },
                ],
                max_tokens: profile.maximumOutputTokens,
                response_format: {
                    type: "json_schema",
                    json_schema: { name: "agent_response", strict: true, schema: JSON.parse(input.responseSchemaJson) },
                },
            }),
        });
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error("Model request failed; upstream outcome requires reconciliation");
        }
        const reader = response.body!.getReader();
        let size = 0;
        const chunks: Uint8Array[] = [];
        try {
            for (;;) {
                const item = await reader.read();
                if (item.done) {
                    break;
                }
                size += item.value.length;
                if (size > 512 * 1024) {
                    await reader.cancel();
                    throw new Error("Model response limit exceeded");
                }
                chunks.push(item.value);
            }
        } finally {
            reader.releaseLock();
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const text = body.choices?.[0]?.message?.content;
        const inputTokens = body.usage?.prompt_tokens,
            outputTokens = body.usage?.completion_tokens;
        if (
            typeof text !== "string" ||
            text.length > 128000 ||
            body.choices?.[0]?.finish_reason !== "stop" ||
            !Number.isSafeInteger(inputTokens) ||
            inputTokens < 0 ||
            !Number.isSafeInteger(outputTokens) ||
            outputTokens < 0
        ) {
            throw new Error("Complete model output and usage are required");
        }
        JSON.parse(text);
        return { text, usage: { input: inputTokens, output: outputTokens }, costMicrounits: null };
    }
}

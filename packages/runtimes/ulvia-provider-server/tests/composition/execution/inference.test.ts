import { expect, test } from "bun:test";
import { ConfiguredModels } from "../../../src/runtime/instances/composition/execution/inference/backend";
import type { ModelProfile } from "../../../src/runtime/instances/composition/execution/inference/backend";
const profile: ModelProfile = {
    ref: "vision",
    name: "Operator model",
    kind: "chat-completions",
    model: "configured-model",
    endpoint: "https://models.example.test/v1/chat/completions",
    credentialRef: "model-key",
    maximumOutputTokens: 100,
    images: true,
};
const input = {
    requestId: crypto.randomUUID(),
    modelRef: "vision",
    prompt: "Compare the attached rendering.",
    responseSchemaJson: '{"type":"object"}',
};
test("configured inference sends actual PNG bytes only to the operator endpoint and preserves usage", async () => {
    let requests = 0,
        authorized = false;
    const models = new ConfiguredModels(
        [profile],
        async (ref) => (ref === "model-key" ? "private-credential" : null),
        async (url, init) => {
            expect(authorized).toBe(true);
            requests++;
            expect(url.href).toBe(profile.endpoint);
            expect(init.redirect).toBe("error");
            const body = JSON.parse(String(init.body));
            expect(body.messages[0].content).toEqual([
                { type: "text", text: input.prompt },
                { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
            ]);
            expect(body.max_tokens).toBe(100);
            expect(body.tools).toBeUndefined();
            return Response.json({
                choices: [{ finish_reason: "stop", message: { content: '{"verified":true}' } }],
                usage: { prompt_tokens: 45, completion_tokens: 5 },
            });
        },
    );
    const result = await models.complete(
        input,
        AbortSignal.timeout(1000),
        async () => {
            authorized = true;
        },
        [{ id: "image", mediaType: "image/png", bytes: new Uint8Array([1, 2, 3]) }],
    );
    expect(result.usage).toEqual({ input: 45, output: 5 });
    expect(requests).toBe(1);
});
test("unsupported images and revoked dispatch never contact an inference endpoint", async () => {
    let requests = 0;
    const transport = async () => {
        requests++;
        return Response.json({});
    };
    const image = { id: "image", mediaType: "image/png" as const, bytes: new Uint8Array([1]) };
    const noImages = new ConfiguredModels([{ ...profile, images: false }], async () => "secret", transport);
    await expect(noImages.complete(input, AbortSignal.timeout(1000), async () => {}, [image])).rejects.toThrow(
        "does not accept images",
    );
    const models = new ConfiguredModels([profile], async () => "secret", transport);
    await expect(
        models.complete(
            input,
            AbortSignal.timeout(1000),
            async () => {
                throw new Error("revoked");
            },
            [image],
        ),
    ).rejects.toThrow("revoked");
    expect(requests).toBe(0);
});

test("only trusted stopped local inference releases compute while charging the whole admitted ceiling", async () => {
    const { inferenceAccounting } = await import(
        "../../../src/runtime/instances/composition/execution/accounting/inference"
    );
    const settled: unknown[] = [],
        unknown: unknown[] = [];
    const budgets = {
        settled: async (...args: unknown[]) => {
            settled.push(args);
        },
        unknown: async (...args: unknown[]) => {
            unknown.push(args);
        },
    } as unknown as Parameters<typeof inferenceAccounting>[0];
    const accounting = inferenceAccounting(budgets);
    const job = {
        id: "model-job",
        owner: JSON.stringify(["instance", "site", "installation"]),
        state: "uncertain",
        error: { code: "OUTCOME_UNCERTAIN", message: "Unknown" },
    } as Parameters<NonNullable<typeof accounting.settled>>[0];
    await accounting.settled!(job, true);
    expect(settled).toHaveLength(0);
    expect(unknown).toHaveLength(1);
    await accounting.settled!(
        { ...job, error: { code: "INFERENCE_STOPPED_TRANSPORT", message: "Unknown exact metering" } },
        true,
    );
    expect(settled).toEqual([
        [
            { owner: { instanceId: "instance", installationId: "installation" }, id: "inference:model-job" },
            { "llm.requests": 1, "llm.inputTokens": 512000, "llm.outputTokens": 32768 },
            { "llm.eventBytes": 1048576 },
        ],
    ]);
    expect(unknown).toHaveLength(1);
});

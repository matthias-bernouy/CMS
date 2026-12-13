import { ConfiguredModels } from "../../../src/runtime/instances/composition/execution/inference/backend";
import { readExecutionProfile } from "../../../src/runtime/instances/composition/execution/profile";
import sharp from "sharp";
import { expect } from "bun:test";
const file = process.env.ULVIA_EXECUTION_PROFILE_FILE;
if (!file) {
    throw new Error("Supply the explicit development execution profile");
}
const profile = await readExecutionProfile(file);
const model = profile.models.find((m) => m.ref === profile.agentModelRef)!;
if (model.kind !== "codex-development") {
    throw new Error("This paid-inference proof requires the explicit development adapter");
}
const answer = String(Math.floor(Math.random() * 900) + 100);
const bytes = await sharp(
    Buffer.from(
        `<svg width="600" height="220" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="220" fill="#153d36"/><rect x="30" y="30" width="540" height="160" rx="20" fill="#fff7de"/><text x="300" y="145" text-anchor="middle" font-family="sans-serif" font-size="100" fill="#153d36">${answer}</text></svg>`,
    ),
)
    .png()
    .toBuffer();
const backend = new ConfiguredModels([model], async () => null);
const result = await backend.complete(
    {
        requestId: crypto.randomUUID(),
        modelRef: model.ref,
        prompt: "Read the three-digit number in the attached image. Return only that number as answer. Do not execute tools.",
        responseSchemaJson: JSON.stringify({
            type: "object",
            properties: { answer: { type: "string" } },
            required: ["answer"],
            additionalProperties: false,
        }),
    },
    AbortSignal.timeout(110000),
    async () => {},
    [{ id: crypto.randomUUID(), mediaType: "image/png", bytes }],
);
expect(JSON.parse(result.text).answer).toBe(answer);
console.log(
    JSON.stringify({
        passed: true,
        actualPixelsRead: true,
        usage: result.usage,
        costMicrounits: result.costMicrounits,
    }),
);

import { stat } from "node:fs/promises";
import { z } from "@bernouy/ulvia-sdk";
import { isAbsolute } from "node:path";
const path = z.string().max(4096).refine(isAbsolute);
const machine = z.strictObject({
    root: path,
    rootfs: path,
    workspaceTemplate: path,
    directory: path,
    launcherImage: z.string().regex(/@sha256:[a-f0-9]{64}$/u),
    guestMemoryMiB: z.int().min(128).max(8192),
    hostMemoryMiB: z.int().min(256).max(12288),
    cpus: z.int().min(1).max(8),
    processes: z.int().min(32).max(2048),
    maximumFileBytes: z
        .int()
        .min(1048576)
        .max(16 * 1024 ** 3),
    maximumMachines: z.int().min(1).max(16),
});
const model = z.object({
    ref: z.string().min(1).max(193),
    name: z.string().min(1).max(128),
    model: z.string().min(1).max(128),
    maximumOutputTokens: z.int().min(1).max(32768),
});
const base = z.strictObject({
    hostStateDirectory: path,
    diagnostics: z
        .strictObject({
            enabled: z.boolean(),
            maximumConversationBytes: z
                .int()
                .min(1048576)
                .max(512 * 1024 ** 2)
                .nullable()
                .optional(),
        })
        .optional(),
    maximumInferenceSeconds: z.int().min(30).max(1800).optional(),
    diagnosticBuild: z
        .string()
        .regex(/^sha256:[a-f0-9]{64}$/u)
        .optional(),
    javascript: machine,
    models: z
        .array(
            z.discriminatedUnion("kind", [
                model.extend({ kind: z.literal("codex-development"), directory: path }).strict(),
                model
                    .extend({
                        kind: z.literal("chat-completions"),
                        endpoint: z.url().max(2048),
                        images: z.boolean().optional(),
                        credentialRef: z.string().min(1).max(512),
                    })
                    .strict(),
            ]),
        )
        .min(1)
        .max(16),
    agentModelRef: z.string().min(1).max(193),
    maximumAgentSeconds: z.int().min(30).max(1800),
});
const schema = base.extend({
    format: z.literal("execution-profile/v4"),
    workspacesFile: path,
    piInstances: z.array(z.string().regex(/^instance:[a-f0-9-]{36}$/u)).max(16),
});
export async function readExecutionProfile(file: string) {
    const source = Bun.file(file);
    if (source.size > 32768) {
        throw new Error("Execution profile too large");
    }
    const profile = schema.parse(await source.json());
    if (
        !profile.models.some((model) => model.ref === profile.agentModelRef) ||
        new Set(profile.models.map((model) => model.ref)).size !== profile.models.length
    ) {
        throw new Error("Invalid model profile references");
    }
    for (const machine of [profile.javascript]) {
        const workspace = await stat(machine.workspaceTemplate);
        if (!workspace.isFile() || workspace.size > 512 * 1024 * 1024 || workspace.size === 0) {
            throw new Error("Workspace template exceeds the admitted compute disk reservation");
        }
    }
    return profile;
}
export type ExecutionProfile = Awaited<ReturnType<typeof readExecutionProfile>>;

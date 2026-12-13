import { exportEvidence } from "./evidence";
import { mkdir, writeFile, rename, lstat } from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import { createHash } from "node:crypto";
import { agentOperatorFeature } from "@bernouy/agents/diagnostics/operator";
import type { AgentOperatorServices } from "@bernouy/agents/diagnostics/operator";
import type { EvidencePage, EvidencePart, Feedback } from "@bernouy/agents/diagnostics";
import { z } from "@bernouy/ulvia-sdk";
import { readPrivateWorkspaceFile } from "../../runtime/instances/composition/execution/accounting/workspaces/configuration";
/** Host operator client: all reads use the admitted operator contract; no direct database export or impersonation. */
process.umask(0o077);
const file = Bun.argv[2];
if (!file || !isAbsolute(file)) {
    throw new Error("An absolute private export request is required");
}
const input = z
    .strictObject({
        format: z.literal("agent-diagnostics-export/v1"),
        providerUrl: z.url().max(2048),
        operatorToken: z.string().min(32).max(2048),
        instanceId: z.string().min(1).max(128),
        conversationId: z.uuid(),
        ownerRef: z.string().min(1).max(512),
        outputDirectory: z.string().max(4096).refine(isAbsolute),
    })
    .parse(await (await readPrivateWorkspaceFile(file, 16384)).json());
const origin = new URL(input.providerUrl);
if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== "/"
) {
    throw new Error("One explicit Provider origin is required");
}
try {
    await lstat(input.outputDirectory);
    throw new Error("Export destination already exists");
} catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
    }
}
const target = { instanceId: input.instanceId, conversationId: input.conversationId, ownerRef: input.ownerRef };
async function query<T>(id: string, value: unknown): Promise<T> {
    const capability = agentOperatorFeature.capabilities.find((cap) => cap.id === id);
    if (!capability) {
        throw new Error("Unsupported operator export operation");
    }
    const body = capability.input.parse(value),
        binding = capability.bindings![0]!;
    const response = await fetch(new URL(binding.path, origin), {
        method: "QUERY",
        headers: { authorization: `Bearer ${input.operatorToken}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Operator export read refused (${response.status})`);
    }
    const reader = response.body!.getReader(),
        chunks: Uint8Array[] = [];
    let size = 0;
    try {
        for (;;) {
            const part = await reader.read();
            if (part.done) {
                break;
            }
            size += part.value.byteLength;
            if (size > 8 * 1024 ** 2) {
                throw new Error("Operator export response exceeds its byte bound");
            }
            chunks.push(part.value);
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
    return capability.output.parse(JSON.parse(Buffer.concat(chunks).toString("utf8"))) as T;
}
type Conversation = Awaited<ReturnType<NonNullable<AgentOperatorServices["agentOperator"]>["conversation"]>>;
let state: Conversation | undefined, head: EvidencePage | undefined;
for (let attempt = 0; attempt < 3; attempt++) {
    const before = await query<Conversation>("conversations.get", target);
    const evidence = await query<EvidencePage>("diagnostics.list", { ...target, limit: 1 });
    const after = await query<Conversation>("conversations.get", target);
    if (before.conversation.revision === after.conversation.revision) {
        state = before;
        head = evidence;
        break;
    }
}
if (!state || !head) {
    throw new Error(
        "Conversation changed during export admission; inspect and retry without replaying any agent action",
    );
}
const cutoff = new Date().toISOString();
const staging = `${input.outputDirectory}.partial-${crypto.randomUUID()}`;
await mkdir(staging, { mode: 0o700 });
await mkdir(join(staging, "evidence"), { mode: 0o700 });
await writeFile(join(staging, "conversation.json"), JSON.stringify(state.conversation, null, 2), {
    mode: 0o600,
    flag: "wx",
});
await writeFile(join(staging, "checkpoint.json"), state.checkpointJson ?? "null", { mode: 0o600, flag: "wx" });
const feedback: Feedback[] = [];
let cursor: string | undefined;
for (let page = 0; page < 20; page++) {
    const result = await query<{ items: Feedback[]; nextCursor: string | null }>("feedback.list", {
        ...target,
        limit: 50,
        ...(cursor ? { cursor } : {}),
    });
    feedback.push(...result.items.filter((item) => item.createdAt <= cutoff));
    if (!result.nextCursor) {
        break;
    }
    if (result.nextCursor === cursor || page === 19) {
        throw new Error("Feedback pagination bound exceeded");
    }
    cursor = result.nextCursor;
}
await writeFile(join(staging, "feedback.json"), JSON.stringify(feedback, null, 2), { mode: 0o600, flag: "wx" });
const manifest = {
    format: "ulvia-agent-diagnostic-export/v1",
    createdAt: cutoff,
    instanceId: input.instanceId,
    conversationId: input.conversationId,
    ownerRef: input.ownerRef,
    conversationRevision: state.conversation.revision,
    through: head.through,
    baselineCaptured: head.baselineCaptured,
    gaps: head.gaps,
    coverage: head.gaps || !head.through || !head.baselineCaptured ? "partial" : "captured",
    feedbackCount: feedback.length,
    conversationDigest: `sha256:${createHash("sha256")
        .update(JSON.stringify(state.conversation, null, 2))
        .digest("hex")}`,
    checkpointDigest: `sha256:${createHash("sha256")
        .update(state.checkpointJson ?? "null")
        .digest("hex")}`,
    feedbackDigest: `sha256:${createHash("sha256")
        .update(JSON.stringify(feedback, null, 2))
        .digest("hex")}`,
};
const exported = await exportEvidence(staging, head, manifest, {
    page: (after) =>
        query<EvidencePage>("diagnostics.list", { ...target, through: manifest.through, after, limit: 50 }),
    part: (evidenceId, part) => query<EvidencePart>("diagnostics.read", { ...target, evidenceId, part }),
});
await rename(staging, input.outputDirectory);
process.stdout.write(
    JSON.stringify({
        outputDirectory: input.outputDirectory,
        coverage: manifest.coverage,
        records: exported.count,
        bytes: exported.bytes,
        gaps: head.gaps,
    }) + "\n",
);

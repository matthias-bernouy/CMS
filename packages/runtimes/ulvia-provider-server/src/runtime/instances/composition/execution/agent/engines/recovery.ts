import type { AgentRecord } from "@bernouy/agents";
import type { Job, JobStore } from "@bernouy/system-jobs";
import type { CustomEntry, FileEntry } from "@earendil-works/pi-coding-agent";
import { z } from "@bernouy/ulvia-sdk";
import type { PiState } from "./pi/state";
const marker = "ulvia.inference-retired/v1";
const receiptSchema = z.strictObject({
    runId: z.string(),
    pendingId: z.string(),
    requestId: z.string(),
    before: z.strictObject({ input: z.int().nonnegative(), output: z.int().nonnegative() }),
    after: z.strictObject({ input: z.int().nonnegative(), output: z.int().nonnegative() }),
    note: z.string().max(2048),
});
/** Discard only an unapplied inference decision. A command receipt is never handled here. */
export async function reconcilePiInference(options: {
    record: Readonly<AgentRecord>;
    state: PiState;
    save(): Promise<void>;
    jobs: JobStore;
    instanceId: string;
    siteId: string;
    now?(): number;
    meter(job: Readonly<Job>): Promise<{ input: number; output: number; note: string } | null>;
}) {
    const { record, state } = options;
    const checkpoint = structuredClone(record.checkpoint),
        run = record.conversation.runs.at(-1);
    if (
        !checkpoint ||
        checkpoint.version !== 2 ||
        checkpoint.pending?.kind !== "model" ||
        !run ||
        state.runId !== run.id ||
        !record.contextJson ||
        state.action?.result === null ||
        state.ready
    ) {
        return null;
    }
    const retained = JSON.parse(record.contextJson),
        pin = JSON.parse(retained.pin);
    if (
        retained.context.siteId !== options.siteId ||
        retained.context.invocation?.instanceId !== options.instanceId ||
        state.pin !== retained.pin ||
        !Array.isArray(pin) ||
        typeof pin[0] !== "string"
    ) {
        throw new Error("Foreign Pi recovery owner");
    }
    const existing = state.entries.findLast((entry) => {
        const row = entry as CustomEntry;
        return (
            row.type === "custom" &&
            row.customType === marker &&
            (row.data as { runId?: string })?.runId === run.id &&
            (row.data as { pendingId?: string })?.pendingId === checkpoint.pending!.id
        );
    }) as CustomEntry | undefined;
    let receipt: z.infer<typeof receiptSchema>;
    if (existing) {
        receipt = receiptSchema.parse(existing.data);
        if (
            receipt.runId !== run.id ||
            state.pendingModel ||
            JSON.stringify(receipt.after) !== JSON.stringify(state.usage)
        ) {
            throw new Error("Pi recovery receipt binding mismatch");
        }
    } else {
        if (!state.pendingModel) {
            return null;
        }
        const job = await options.jobs.get(
            JSON.stringify([options.instanceId, options.siteId, pin[0]]),
            state.pendingModel.id,
        );
        if (!job || job.kind !== "llm.requests" || !["succeeded", "failed", "uncertain"].includes(job.state)) {
            return null;
        }
        const lastTool = state.entries.findLastIndex((entry) => {
            const row = entry as { type: string; message?: { role: string } };
            return row.type === "message" && row.message?.role === "toolResult";
        });
        const failures = state.entries.slice(lastTool + 1).filter((entry) => {
            const row = entry as CustomEntry;
            return (
                row.type === "custom" && row.customType === marker && (row.data as { runId?: string })?.runId === run.id
            );
        }).length;
        if (job.state === "uncertain" && failures > 0) {
            const stoppedAt = Date.parse(job.updatedAt);
            if (!Number.isFinite(stoppedAt)) {
                throw new Error("Invalid terminal inference timestamp");
            }
            const delay = Math.min(900000, 5000 * 2 ** Math.min(failures, 8));
            if ((options.now ?? Date.now)() < stoppedAt + delay) {
                return null;
            }
        }
        const usage = await options.meter(job);
        if (!usage) {
            return null;
        }
        receipt = receiptSchema.parse({
            runId: run.id,
            pendingId: checkpoint.pending.id,
            requestId: job.id,
            before: checkpoint.usage,
            after: { input: state.usage.input + usage.input, output: state.usage.output + usage.output },
            note: usage.note,
        });
        const last = state.entries.at(-1) as FileEntry | undefined;
        state.entries.push({
            type: "custom",
            customType: marker,
            id: crypto.randomUUID(),
            parentId: last && "id" in last ? last.id : null,
            timestamp: new Date().toISOString(),
            data: receipt,
        });
        // Old retry receipts are diagnostic history. Keep a bounded recent window for backoff,
        // including the newest exact receipt needed if host checkpoint persistence is interrupted.
        const retries = state.entries.filter((entry) => (entry as CustomEntry).customType === marker);
        const keep = new Set(retries.slice(-8));
        const removed = new Map(
            retries
                .filter((entry) => !keep.has(entry))
                .map((entry) => {
                    const row = entry as CustomEntry;
                    return [row.id, row.parentId];
                }),
        );
        state.entries = state.entries
            .filter((entry) => (entry as CustomEntry).customType !== marker || keep.has(entry))
            .map((entry) => {
                const row = entry as CustomEntry;
                let parentId = row.parentId;
                const visited = new Set<string>();
                while (parentId && removed.has(parentId)) {
                    if (visited.has(parentId)) {
                        throw new Error("Cyclic inference receipt ancestry");
                    }
                    visited.add(parentId);
                    parentId = removed.get(parentId)!;
                }
                return parentId === row.parentId ? entry : { ...row, parentId };
            });
        state.usage = { ...receipt.after };
        state.pendingModel = null;
        if (run.state === "cancelled") {
            state.finished = true;
        }
        await options.save();
    }
    if (run.state === "cancelled" && !state.finished) {
        state.finished = true;
        await options.save();
    }
    if (JSON.stringify(receipt.before) !== JSON.stringify(checkpoint.usage)) {
        throw new Error("Pi host checkpoint changed since recovery");
    }
    checkpoint.usage = { ...receipt.after };
    checkpoint.pending = null;
    checkpoint.usageUncertain = false;
    checkpoint.status = "paused";
    checkpoint.revision++;
    checkpoint.observations.push({
        review: `${receipt.note} The unapplied model decision was retired; no CMS tool was dispatched from it. ${run.state === "cancelled" ? "The cancelled task remains stopped." : "Continue the current user request from saved files and verified resources."}`,
    });
    return checkpoint;
}

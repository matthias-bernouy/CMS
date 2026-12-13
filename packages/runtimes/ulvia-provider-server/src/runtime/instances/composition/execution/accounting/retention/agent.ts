import { z } from "@bernouy/ulvia-sdk";
import type { AgentRecord } from "@bernouy/agents";
import type { JobStore } from "@bernouy/system-jobs";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import type { ExecutionBudgets } from "../budgets";
import { PrivateRecords } from "../../stores/private";
import { childId } from "../../agent/state/identity";
import type { RetainedAgentAuthority } from "../../agent/authority";
import { evidenceExpiry } from "./expiry";
import { compactReceipt } from "./receipts";
const schema = z.strictObject({
    format: z.literal("agent-evidence-retention/v1"),
    revision: z.int().min(1),
    through: z.int().min(0),
});
export async function agentEvidenceRetention(
    db: Db,
    crypto: FieldCrypto,
    instanceId: string,
    siteId: string,
    jobs: JobStore,
    budgets: ExecutionBudgets,
) {
    const cursors = new PrivateRecords<z.infer<typeof schema>>(
        db,
        "agent_evidence_retention",
        instanceId,
        crypto,
        4096,
    );
    await cursors.init();
    const expiry = await evidenceExpiry(db, crypto, instanceId, (owner, id, runId) =>
        compactReceipt(jobs, budgets, owner, id, runId),
    );
    const checkpointed = async (record: Readonly<AgentRecord>) => {
        const checkpoint = record.checkpoint,
            run = record.conversation.runs.at(-1);
        if (checkpoint?.version !== 2 || !run || !record.contextJson) {
            return;
        }
        const retained: RetainedAgentAuthority = JSON.parse(record.contextJson),
            pin = JSON.parse(retained.pin);
        if (
            retained.context.invocation?.instanceId !== instanceId ||
            retained.context.siteId !== siteId ||
            !Array.isArray(pin) ||
            typeof pin[0] !== "string"
        ) {
            throw new Error("Foreign evidence retention owner");
        }
        const owner = JSON.stringify([instanceId, siteId, pin[0]]),
            target = Math.max(0, checkpoint.steps - 64);
        if (checkpoint.result || (run.state !== "running" && record.lease === null)) {
            await expiry.schedule(owner, run.id, checkpoint.steps);
        }
        let cursor = await cursors.get(owner, run.id);
        if (!cursor) {
            if (!target) {
                return;
            }
            await cursors.insert(owner, run.id, 1, { format: "agent-evidence-retention/v1", revision: 1, through: 0 });
            cursor = await cursors.get(owner, run.id);
        }
        let retainedCursor = schema.parse(cursor);
        const end = Math.min(target, retainedCursor.through + 4);
        for (let step = retainedCursor.through + 1; step <= end; step++) {
            for (const kind of ["model", "review", "execution"]) {
                await compactReceipt(jobs, budgets, owner, childId(run.id, `${kind}:${step}`), run.id);
            }
            const next = { ...retainedCursor, revision: retainedCursor.revision + 1, through: step };
            if (!(await cursors.replace(owner, run.id, next.revision, retainedCursor.revision, next))) {
                throw new Error("Evidence retention cursor conflict");
            }
            retainedCursor = next;
        }
    };
    return { checkpointed, sweep: expiry.sweep };
}

import { z } from "@bernouy/ulvia-sdk";
import { validateTaskCheckpoint } from "@bernouy/agent-runtime";
import type { AgentRecord } from "../interfaces/Agents";
import { conversation } from "../schemas/public";
const runLease = z.strictObject({
    id: z.string().uuid(),
    expiresAt: z.int().min(1),
    cancelRequested: z.boolean(),
    hostId: z.string().min(1).max(193),
    epoch: z.string().min(1).max(193),
});
const workspaceLease = runLease
    .extend({
        kind: z.literal("workspace"),
        action: z.enum(["suspend", "delete", "recover"]),
        expectedIncarnation: z.int().min(1),
        expectedRevision: z.int().min(1).nullable(),
    })
    .strict();
const lease = z.union([runLease, workspaceLease]);
export const maximumContextLength = 32768;
const schema = z.strictObject({
    owner: z.string().min(1).max(512),
    conversation,
    checkpoint: z.unknown(),
    contextJson: z.string().max(maximumContextLength).nullable(),
    lease: lease.nullable(),
});
/** Authoritative fields are mandatory; derived database indexes do not supply defaults. */
export function parseAgentRecord(value: unknown): AgentRecord {
    const result = schema.parse(value);
    if (result.checkpoint !== null) {
        validateTaskCheckpoint(result.checkpoint as AgentRecord["checkpoint"] & {});
    }
    if (
        result.lease &&
        !("kind" in result.lease) &&
        (!result.checkpoint || !result.contextJson || result.conversation.runs.at(-1)?.state !== "running")
    ) {
        throw new Error("Invalid persisted agent lease");
    }
    if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 2 * 1024 * 1024) {
        throw new Error("Persisted agent record exceeds its bound");
    }
    return result as AgentRecord;
}

const headSchema = z.strictObject({ revision: z.int().min(1), lease: lease.nullable() });
export const parseAgentHead = (value: unknown) => headSchema.parse(value);

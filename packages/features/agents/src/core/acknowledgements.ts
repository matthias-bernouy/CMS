import { z } from "@bernouy/ulvia-sdk";
import { AgentError } from "./errors";
import type { AgentOptions, AgentRecord, AgentRun } from "../interfaces/Agents";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
const receipt = z.strictObject({
    format: z.literal("agent-run-acknowledgement/v1"),
    runId: z.uuid(),
    administrator: z.string().min(1).max(512),
});
const eventType = "uncertainty.acknowledged";
/** Only this host command emits this event type. Model/tool text remains under other fixed event types. */
export function hasRunAcknowledgement(run: AgentRun, owner: string) {
    return run.events.some((event) => {
        if (event.type !== eventType) {
            return false;
        }
        const value = receipt.parse(JSON.parse(event.text));
        if (value.runId !== run.id || value.administrator !== owner) {
            throw new AgentError("CORE_UNAVAILABLE", "Acknowledgement binding mismatch");
        }
        return true;
    });
}
export async function acknowledgeRun(
    options: AgentOptions,
    record: AgentRecord,
    context: ProviderCapabilityInvocationContext,
    input: { runId: string; expectedRevision: number; acknowledgeUncertainEffects: boolean },
) {
    if (input.acknowledgeUncertainEffects !== true) {
        throw new AgentError("INVALID_INPUT");
    }
    const run = record.conversation.runs.find((r) => r.id === input.runId);
    if (!run) {
        throw new AgentError("NOT_FOUND");
    }
    if (hasRunAcknowledgement(run, record.owner)) {
        return { acknowledged: true as const, conversationRevision: record.conversation.revision };
    }
    if (record.conversation.revision !== input.expectedRevision) {
        throw new AgentError("REVISION_CONFLICT");
    }
    if (record.lease || record.conversation.runs.some((r) => r.state === "running") || run.usageUncertain) {
        throw new AgentError("BUSY");
    }
    if (run.state !== "uncertain") {
        throw new AgentError("INVALID_INPUT");
    }
    const text = JSON.stringify({ format: "agent-run-acknowledgement/v1", runId: run.id, administrator: record.owner });
    if (run.events.length >= 256 || JSON.stringify(record.conversation).length + text.length > 512 * 1024) {
        throw new AgentError("QUOTA_EXCEEDED");
    }
    run.events.push({ at: new Date().toISOString(), type: eventType, text });
    const expected = record.conversation.revision++;
    record.conversation.updatedAt = new Date().toISOString();
    await options.authority.administrator(context);
    if (!(await options.store.replace(record, expected, "acknowledgement"))) {
        throw new AgentError("REVISION_CONFLICT");
    }
    return { acknowledged: true as const, conversationRevision: record.conversation.revision };
}

import type { AgentOptions, AgentRecord } from "../../interfaces/Agents";
import { AgentError } from "../errors";
/** The active record is a window; its previous contents are durably archived before eviction. */
export async function rollConversation(options: AgentOptions, record: AgentRecord, durable: boolean) {
    const conversation = record.conversation;
    if (
        conversation.runs.length < 40 &&
        conversation.messages.length < 80 &&
        Buffer.byteLength(JSON.stringify(conversation)) < 512 * 1024
    ) {
        return;
    }
    if (!durable) {
        throw new AgentError("QUOTA_EXCEEDED");
    }
    if (!options.archiveConversation) {
        throw new AgentError(
            "CORE_UNAVAILABLE",
            "Durable conversation archival is required before rolling its active window",
        );
    }
    await options.archiveConversation(structuredClone(record));
    conversation.runs = conversation.runs.slice(-8).map((run) => ({ ...run, events: [] }));
    conversation.messages = conversation.messages.slice(-16);
    while (conversation.messages.length > 2 && Buffer.byteLength(JSON.stringify(conversation.messages)) > 256 * 1024) {
        conversation.messages.shift();
    }
}

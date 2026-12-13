import { conversationArchive } from "./history/conversations";
import { agentWorkspaceClaims } from "./workspaces";
import { agentHistory } from "./history/journal";
import type { ModelMediaStore, MediaRecord } from "@bernouy/llm";
import { parseAgentRecord, parseAgentHead } from "@bernouy/agents";
import type { BudgetTicket, ExecutionBudgets } from "../accounting/budgets";
import { createHash } from "node:crypto";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import type { SandboxEnvironments, Environment } from "@bernouy/sandbox-service";
import type { AgentStore, AgentRecord, AgentConversationSummary } from "@bernouy/agents";
import { PrivateRecords } from "./private";
export async function executionStores(db: Db, crypto: FieldCrypto, scope: string, budgets: ExecutionBudgets) {
    const mediaRecords = new PrivateRecords<MediaRecord>(db, "llm_media", scope, crypto, 6 * 1024 * 1024);
    const environmentRecords = new PrivateRecords<Environment>(db, "sandbox_environments", scope, crypto);
    const agentRecords = new PrivateRecords<AgentRecord>(
        db,
        "agent_conversations",
        scope,
        crypto,
        2 * 1024 * 1024,
        ({ conversation: c }) => ({
            id: c.id,
            revision: c.revision,
            title: c.title,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt,
        }),
        (record) => ({
            leaseUntil: record.lease?.expiresAt ?? null,
            leaseKind: record.lease?.kind === "workspace" ? ("workspace" as const) : ("run" as const),
            leaseHost: record.lease?.hostId ?? null,
            leaseEpoch: record.lease?.epoch ?? null,
            usagePending: record.conversation.runs.at(-1)?.usageUncertain ?? false,
        }),
        (record) => ({ revision: record.conversation.revision, lease: record.lease }),
    );
    await Promise.all([mediaRecords, environmentRecords, agentRecords].map((store) => store.init()));
    const media: ModelMediaStore = {
        get: (owner, id) => mediaRecords.get(owner, id),
        async put(owner, record) {
            // Tombstones forbid reusing a released immutable image identifier.
            if (await mediaRecords.get(owner, record.id)) {
                return false;
            }
            await budgets.hold(owner, `llm-media:${record.id}`, { "llm.mediaBytes": record.sizeBytes });
            return mediaRecords.insert(owner, record.id, 1, record);
        },
        async remove(owner, record) {
            if (
                record.base64 !== null &&
                !(await mediaRecords.replace(owner, record.id, 2, 1, { ...record, base64: null }))
            ) {
                const current = await mediaRecords.get(owner, record.id);
                if (current?.base64 !== null) {
                    throw new Error("Media deletion conflict");
                }
            }
            await budgets.stopped(owner, `llm-media:${record.id}`);
        },
    };
    const sandbox: SandboxEnvironments = {
        get: (owner, id) => environmentRecords.get(owner, id),
        async insert(owner, value) {
            await budgets.hold(owner, `sandbox-environment:${value.id}:${value.epoch}`, { "sandbox.environments": 1 });
            return environmentRecords.insert(owner, value.id, value.epoch, value);
        },
        replace: (owner, value, expected) => environmentRecords.replace(owner, value.id, value.epoch, expected, value),
    };
    const agents: AgentStore = {
        async head(owner, id) {
            const head = await agentRecords.head(owner, id);
            return head ? parseAgentHead(head) : null;
        },
        interrupted: async (...args) => (await agentRecords.interrupted(...args)).map(parseAgentRecord),
        async unsettled(after, limit) {
            const result = await agentRecords.unsettled(after, limit);
            return { ...result, items: result.items.map(parseAgentRecord) };
        },
        async get(owner, id) {
            const record = await agentRecords.get(owner, id);
            return record ? parseAgentRecord(record) : null;
        },
        async insert(record) {
            const id = createHash("sha256")
                .update(JSON.stringify([record.owner, record.conversation.id]))
                .digest("hex");
            await budgets.hold(await budgets.source(), `agent-conversation:${id}`, {
                "agents.conversations": 1,
                "agents.transcriptBytes": 2 * 1024 * 1024,
                "agents.eventBytes": 2 * 1024 * 1024,
            });
            return agentRecords.insert(record.owner, record.conversation.id, record.conversation.revision, record);
        },
        async replace(record, expected, purpose) {
            let ticket: BudgetTicket | undefined;
            if (purpose === "admission") {
                parseAgentRecord(record);
                ticket = await budgets.hold(
                    await budgets.source(),
                    `agent-run:${record.conversation.runs.at(-1)!.id}`,
                    {
                        "agents.runs": 1,
                    },
                );
            }
            const saved = await agentRecords.replace(
                record.owner,
                record.conversation.id,
                record.conversation.revision,
                expected,
                record,
            );
            // Only a definitive revision conflict proves that this unique run was never admitted.
            if (!saved && ticket?.reserved) {
                await budgets.settled(ticket);
            }
            return saved;
        },
        list: (owner, after, limit) => agentRecords.listMetadata<AgentConversationSummary>(owner, after, limit),
    };
    return {
        archiveConversation: await conversationArchive(db, crypto, scope, budgets),
        sandbox,
        agents,
        media,
        history: await agentHistory(db, crypto, scope, budgets),
        workspaceClaims: await agentWorkspaceClaims(db, crypto, scope),
    };
}

import { createHash } from "node:crypto";
import type { ExecutionBudgets } from "../../accounting/budgets";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import type { AgentRecord, AgentConversation } from "@bernouy/agents";
import { PrivateRecords } from "../private";
/** Immutable, owner-bound history windows have no TTL. Projection windows never delete their source. */
export async function conversationArchive(db: Db, crypto: FieldCrypto, scope: string, budgets: ExecutionBudgets) {
    const records = new PrivateRecords<AgentConversation>(
        db,
        "agent_conversation_windows",
        scope,
        crypto,
        2 * 1024 ** 2,
        (value) => ({ conversationId: value.id, revision: value.revision, updatedAt: value.updatedAt }),
    );
    await records.init();
    const archive = async (record: Readonly<AgentRecord>) => {
        const value = record.conversation,
            id = `${value.id}:${value.revision}`;
        const key = createHash("sha256")
            .update(JSON.stringify([record.owner, id]))
            .digest("hex");
        await budgets.hold(await budgets.source(), `agent-window:${key}`, { "agents.transcriptBytes": 2 * 1024 ** 2 });
        if (!(await records.insert(record.owner, id, value.revision, value))) {
            const previous = await records.get(record.owner, id);
            if (JSON.stringify(previous) !== JSON.stringify(value)) {
                throw new Error("Conversation archive binding conflict");
            }
        }
    };

    const get = async (owner: string, conversationId: string, revision: number) => {
        const window = await records.get(owner, conversationId + ":" + revision);
        if (window && (window.id !== conversationId || window.revision !== revision)) {
            throw new Error("Conversation window binding mismatch");
        }
        return window;
    };
    // Index order is opaque. Fetch two keys for lookahead and decrypt only the requested window.
    const read = async (owner: string, conversationId: string, cursor?: number) => {
        const prefix = conversationId + ":";
        const rows = await db
            .collection<{ id: string }>("agent_conversation_windows")
            .find(
                {
                    scope,
                    owner,
                    id: { $gt: cursor === undefined ? prefix : prefix + cursor, $lt: conversationId + ";" },
                },
                { projection: { id: 1, _id: 0 }, maxTimeMS: 5000 },
            )
            .sort({ id: 1 })
            .limit(2)
            .toArray();
        const first = rows[0];
        if (!first) {
            return { window: null, nextCursor: null };
        }
        const revision = Number(first.id.slice(prefix.length));
        if (!Number.isSafeInteger(revision) || revision < 1 || prefix + revision !== first.id) {
            throw new Error("Invalid archived conversation revision");
        }
        const window = await get(owner, conversationId, revision);
        if (!window) {
            throw new Error("Missing archived conversation");
        }
        return { window, nextCursor: rows.length > 1 ? revision : null };
    };
    return Object.assign(archive, { read, get });
}

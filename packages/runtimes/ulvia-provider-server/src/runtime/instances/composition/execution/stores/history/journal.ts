import { createHash } from "node:crypto";
import type { Db, Collection } from "mongodb";
import type { FieldCrypto, EncryptedBlob } from "@bernouy/envelope-crypto";
import type { AgentEvent, AgentHistory, AgentHistoryEntry } from "@bernouy/agents";
import type { ExecutionBudgets } from "../../accounting/budgets";
import { historyCodec, pageSize, preview } from "./codec";
type Row = {
    scope: string;
    owner: string;
    conversationId: string;
    runId: string;
    page: number;
    revision: number;
    payload: EncryptedBlob | null;
    expiresAt: Date | null;
    createdAt: Date;
};
/** Head CAS atomically commits an append; immutable pages are visible only below the committed head. */
export async function agentHistory(db: Db, crypto: FieldCrypto, scope: string, budgets: ExecutionBudgets) {
    const heads: Collection<Row> = db.collection("agent_activity_heads"),
        pages: Collection<Row> = db.collection("agent_activity_pages");
    await Promise.all([
        heads.createIndex({ scope: 1, owner: 1, conversationId: 1, runId: 1 }, { unique: true }),
        pages.createIndex({ scope: 1, owner: 1, conversationId: 1, runId: 1, page: 1 }, { unique: true }),
        heads.createIndex({ scope: 1, expiresAt: 1 }),
        pages.createIndex({ scope: 1, owner: 1, conversationId: 1, createdAt: -1 }),
    ]);
    const codec = historyCodec(crypto, scope),
        holds = new Map<string, Promise<void>>(),
        retained = (row: Row, now = new Date()) => {
            if (!Object.hasOwn(row, "expiresAt") || (row.expiresAt !== null && !(row.expiresAt instanceof Date))) {
                throw new Error("Invalid activity retention state");
            }
            return row.expiresAt === null || row.expiresAt > now;
        };
    const query = (owner: string, conversationId: string, runId: string) => ({ scope, owner, conversationId, runId });
    const decode = async (row: Row, kind = "head") => {
        retained(row);
        return row.payload
            ? codec.unpack(
                  row.owner,
                  row.conversationId,
                  row.runId,
                  row.page,
                  kind,
                  kind === "head" ? row.revision : 0,
                  row.payload,
              )
            : [];
    };
    const archive = async (row: Row, events: AgentEvent[]) => {
        const value = {
            scope: row.scope,
            owner: row.owner,
            conversationId: row.conversationId,
            runId: row.runId,
            page: row.page,
            createdAt: row.createdAt,
            expiresAt: row.expiresAt,
            revision: 1,
            payload: await codec.pack(row.owner, row.conversationId, row.runId, row.page, "page", 0, events),
        };
        try {
            await pages.insertOne(value);
        } catch (error) {
            if (!error || typeof error !== "object" || !("code" in error) || error.code !== 11000) {
                throw error;
            }
            const previous = await pages.findOne({
                ...query(row.owner, row.conversationId, row.runId),
                page: row.page,
            });
            if (!previous || JSON.stringify(await decode(previous, "page")) !== JSON.stringify(events)) {
                throw new Error("Agent history page conflict");
            }
        }
    };
    async function trim(owner: string, conversationId: string, runId: string) {
        const old = await heads
            .find({ scope, owner, conversationId, runId: { $ne: runId }, payload: { $ne: null } }, { maxTimeMS: 5000 })
            .limit(2)
            .toArray();
        for (const row of old) {
            const events = await decode(row);
            if (events.length) {
                await archive(row, events);
            }
            await heads.updateOne(
                { ...query(owner, conversationId, row.runId), revision: row.revision },
                { $set: { payload: null, page: row.page + 1 }, $inc: { revision: 1 } },
            );
        }
    }
    const holdPage = async (owner: string, conversationId: string, runId: string, page: number) => {
        const key = JSON.stringify([owner, conversationId, runId, page]);
        let held = holds.get(key);
        if (!held) {
            held = (async () => {
                await budgets.hold(
                    await budgets.source(),
                    `agent-history:${createHash("sha256").update(key).digest("hex")}`,
                    { "agents.eventBytes": 256 * 1024 },
                );
            })();
            holds.set(key, held);
            if (holds.size > 128) {
                holds.delete(holds.keys().next().value!);
            }
            void held.catch(() => holds.delete(key));
        }
        await held;
    };
    const api: AgentHistory = {
        async append(owner, conversationId, runId, event) {
            const item = preview(event),
                filter = query(owner, conversationId, runId);
            for (let attempt = 0; attempt < 8; attempt++) {
                const current = await heads.findOne(filter, { maxTimeMS: 5000 }),
                    now = new Date(),
                    expiresAt = null;
                if (!current) {
                    const row = {
                        ...filter,
                        page: 0,
                        revision: 1,
                        expiresAt,
                        createdAt: now,
                        payload: await codec.pack(owner, conversationId, runId, 0, "head", 1, [item]),
                    };
                    await holdPage(owner, conversationId, runId, 0);
                    try {
                        await heads.insertOne(row);
                        await trim(owner, conversationId, runId);
                        return;
                    } catch (error) {
                        if (error && typeof error === "object" && "code" in error && error.code === 11000) {
                            continue;
                        }
                        throw error;
                    }
                }
                const events = retained(current, now) ? await decode(current) : [];
                const rollover = events.length === pageSize || current.payload === null || !retained(current, now);
                if (events.length === pageSize) {
                    await archive(current, events);
                }
                const page = current.page + (rollover ? 1 : 0);
                if (!Number.isSafeInteger((page + 1) * pageSize)) {
                    throw new Error("Agent history sequence overflow");
                }
                await holdPage(owner, conversationId, runId, page);
                const next = rollover ? [item] : [...events, item],
                    revision = current.revision + 1;
                const payload = await codec.pack(owner, conversationId, runId, page, "head", revision, next);
                const changed = await heads.updateOne(
                    { ...filter, revision: current.revision },
                    { $set: { payload, page, revision, expiresAt, ...(rollover ? { createdAt: now } : {}) } },
                );
                if (changed.modifiedCount) {
                    await trim(owner, conversationId, runId);
                    return;
                }
            }
            throw new Error("Agent history append conflict");
        },
        async list(owner, conversationId, runId, after, limit) {
            if (!Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
                throw new Error("Invalid activity page");
            }
            const filter = query(owner, conversationId, runId),
                head = await heads.findOne(filter, { maxTimeMS: 5000 });
            if (!head) {
                return { items: [], nextCursor: null, earliestSequence: null, truncated: false };
            }
            const now = new Date(),
                where = {
                    ...filter,
                    page: { $lt: head.page },
                    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
                };
            const earliest = await pages.findOne(where, {
                sort: { page: 1 },
                projection: { page: 1 },
                maxTimeMS: 5000,
            });
            const rows = await pages
                .find({ ...where, page: { $lt: head.page, $gte: Math.floor(after / pageSize) } }, { maxTimeMS: 5000 })
                .sort({ page: 1 })
                .limit(Math.ceil(limit / pageSize) + 1)
                .toArray();
            const items: AgentHistoryEntry[] = [];
            for (const row of rows) {
                const values = await decode(row, "page");
                values.forEach((value, i) => items.push({ ...value, sequence: row.page * pageSize + i + 1 }));
            }
            const tail = retained(head, now) ? await decode(head) : [];
            tail.forEach((value, i) => items.push({ ...value, sequence: head.page * pageSize + i + 1 }));
            const available = items.filter((e) => e.sequence > after),
                first = earliest ? earliest.page * pageSize + 1 : tail.length ? head.page * pageSize + 1 : null;
            return {
                items: available.slice(0, limit),
                nextCursor: available.length > limit ? available[limit - 1]!.sequence : null,
                earliestSequence: first,
                truncated:
                    first === null ? head.page > 0 || head.payload === null || !retained(head, now) : after + 1 < first,
            };
        },
    };
    return { api, async sweep() {} };
}

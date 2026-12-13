import type { Db } from "mongodb";
import type { AgentRecord } from "@bernouy/agents";
import type { Evidence } from "@bernouy/agents/diagnostics";
import type { MongoAgentDiagnostics } from "./store";
import { redactEvidence } from "./redact";
import { sha } from "./blobs";
type Reference = { evidenceId: string; digest: string };
type Row = { scope: string; owner: string; conversationId: string; digest: string; evidenceId: string };
type Trace = { traceId: string; spanId: string; parentSpanId?: string };
/** Lossless checkpoint fragments survive restarts; repeated snapshots reuse their existing evidence. */
export class CheckpointFragments {
    private readonly rows;
    private readonly cache = new Map<string, Reference>();
    private readonly pending = new Map<string, Promise<Reference>>();
    constructor(
        db: Db,
        private readonly scope: string,
        private readonly archive: MongoAgentDiagnostics,
    ) {
        this.rows = db.collection<Row>("agent_checkpoint_fragments");
    }
    async init() {
        await this.rows.createIndex({ scope: 1, owner: 1, conversationId: 1, digest: 1 }, { unique: true });
    }
    private reference(record: Readonly<AgentRecord>, path: string, value: unknown, trace?: Trace): Promise<Reference> {
        const fragment = redactEvidence({ path, value }).value;
        const digest = sha(JSON.stringify(fragment));
        const where = { scope: this.scope, owner: record.owner, conversationId: record.conversation.id, digest };
        const key = JSON.stringify(where);
        const previous = this.cache.get(key);
        if (previous) {
            this.cache.delete(key);
            this.cache.set(key, previous);
            return Promise.resolve(previous);
        }
        const active = this.pending.get(key);
        if (active) {
            return active;
        }
        if (this.pending.size >= 32) {
            return Promise.reject(new Error("Checkpoint fragment concurrency exceeded"));
        }
        const work = (async () => {
            const stored = await this.rows.findOne(where, { maxTimeMS: 5000 });
            let reference: Reference;
            if (stored) {
                await this.archive.verifyReference(record.owner, record.conversation.id, stored.evidenceId, digest);
                reference = { evidenceId: stored.evidenceId, digest };
            } else {
                const evidence: Evidence | undefined | void = await this.archive.capture(
                    record.owner,
                    record.conversation.id,
                    record.conversation.runs.at(-1)?.id ?? null,
                    "agent.checkpoint.fragment",
                    fragment,
                    trace,
                );
                if (!evidence) {
                    throw new Error("Checkpoint fragment was not retained");
                }
                await this.rows.updateOne(
                    where,
                    { $setOnInsert: { ...where, evidenceId: evidence.id } },
                    { upsert: true },
                );
                const retained = await this.rows.findOne(where, { maxTimeMS: 5000 });
                if (!retained) {
                    throw new Error("Checkpoint fragment reference unavailable");
                }
                reference = { evidenceId: retained.evidenceId, digest };
            }
            if (this.cache.size >= 1024) {
                this.cache.delete(this.cache.keys().next().value!);
            }
            this.cache.set(key, reference);
            return reference;
        })().finally(() => this.pending.delete(key));
        this.pending.set(key, work);
        return work;
    }
    async snapshot(record: Readonly<AgentRecord>, trace?: Trace) {
        const conversation = record.conversation;
        const messages: Reference[] = [];
        for (const [index, message] of conversation.messages.entries()) {
            messages.push(await this.reference(record, `messages.${index}`, message, trace));
        }
        const runs = [];
        for (const run of conversation.runs) {
            const events: Reference[] = [];
            for (const event of run.events) {
                // Preview eviction changes indices; content identity remains stable within the run.
                events.push(await this.reference(record, `runs.${run.id}.event`, event, trace));
            }
            runs.push({ ...run, events });
        }
        const observations: Reference[] = [];
        for (const observation of record.checkpoint?.observations ?? []) {
            observations.push(await this.reference(record, "checkpoint.observation", observation, trace));
        }
        return {
            format: "ulvia-agent-checkpoint/v1",
            conversation: { ...conversation, messages, runs },
            checkpoint: record.checkpoint ? { ...record.checkpoint, observations } : null,
        };
    }
}

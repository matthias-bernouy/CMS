import { evidenceSchema } from "@bernouy/agents/diagnostics";
import { headSchema } from "./state";
import type { DiagnosticHead } from "./state";
import { currentTraceContext } from "@bernouy/logging/tracing";
import { DiagnosticResources } from "./resources";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import type {
    DiagnosticsStore,
    Evidence,
    EvidencePageInput,
    EvidencePartInput,
    Feedback,
    ExportManifest,
} from "@bernouy/agents/diagnostics";
import { PrivateRecords } from "../private";
import { EvidenceBlobs, sha } from "./blobs";
import { redactEvidence } from "./redact";
type Index = { scope: string; owner: string; conversationId: string; id: string; sequence: number };
export class MongoAgentDiagnostics implements DiagnosticsStore {
    readonly blobs;
    private readonly heads;
    private readonly indexes;
    private readonly records;
    private readonly resources;
    private pending = 0;
    private tail: Promise<unknown> = Promise.resolve();
    constructor(
        db: Db,
        crypto: FieldCrypto,
        private readonly scope: string,
        private readonly reserve: (owner: string, conversationId: string) => Promise<void>,
        private readonly maximumBytes: number | null = null,
    ) {
        if (
            maximumBytes !== null &&
            (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1048576 || maximumBytes > 512 * 1024 ** 2)
        ) {
            throw new Error("Invalid diagnostic conversation allocation");
        }
        this.blobs = new EvidenceBlobs(db, crypto, scope);
        this.heads = db.collection<DiagnosticHead>("agent_diagnostic_heads");
        this.indexes = db.collection<Index>("agent_diagnostic_index");
        this.records = new PrivateRecords<Evidence>(db, "agent_diagnostic_records", scope, crypto, 32768);
        this.resources = new DiagnosticResources(
            db,
            crypto,
            scope,
            (owner, input) =>
                this.capture(owner, input.conversationId, input.runId, "feedback", input, currentTraceContext()).then(
                    () => {},
                ),
            reserve,
        );
    }
    async init() {
        await Promise.all([
            this.blobs.init(),
            this.records.init(),
            this.resources.init(),
            this.heads.createIndex({ scope: 1, owner: 1, conversationId: 1 }, { unique: true }),
            this.indexes.createIndex({ scope: 1, owner: 1, conversationId: 1, sequence: 1 }, { unique: true }),
        ]);
    }
    async capture(
        owner: string,
        conversationId: string,
        runId: string | null,
        kind: string,
        value: unknown,
        trace?: { traceId: string; spanId: string; parentSpanId?: string },
    ) {
        if (this.pending >= 32) {
            await this.gap(owner, conversationId);
            return;
        }
        this.pending++;
        let reserved = false;
        const work = this.tail
            .then(async () => {
                await this.reserve(owner, conversationId);
                const clean = redactEvidence(value),
                    text = JSON.stringify(clean.value);
                const where = { scope: this.scope, owner, conversationId };
                const byteLength = Buffer.byteLength(text);
                await this.heads.updateOne(
                    where,
                    { $setOnInsert: { ...where, sequence: 0, bytes: 0, failures: 0, baselineSequence: null } },
                    { upsert: true },
                );
                headSchema.parse(await this.heads.findOne(where));
                // Charge before blob writes: an interrupted capture must not create unaccounted orphan bytes.
                const head = await this.heads.findOneAndUpdate(
                    {
                        ...where,
                        bytes: { $lte: (this.maximumBytes ?? Number.MAX_SAFE_INTEGER) - byteLength },
                        sequence: { $lt: Number.MAX_SAFE_INTEGER },
                    },
                    { $inc: { sequence: 1, bytes: byteLength } },
                    { returnDocument: "after" },
                );
                if (!head) {
                    throw new Error("Diagnostic conversation allocation exhausted");
                }
                reserved = true;
                const blob = await this.blobs.put(owner, text);
                const item: Evidence = {
                    id: crypto.randomUUID(),
                    conversationId,
                    runId,
                    sequence: head!.sequence,
                    kind,
                    at: new Date().toISOString(),
                    traceId: trace?.traceId ?? null,
                    invocationId: trace?.spanId ?? null,
                    parentInvocationId: trace?.parentSpanId ?? null,
                    ...blob,
                    redacted: clean.redacted,
                };
                if (!(await this.records.insert(owner, item.id, 1, item))) {
                    throw new Error("Diagnostic identity conflict");
                }
                await this.indexes.insertOne({ ...where, id: item.id, sequence: item.sequence });
                if (
                    kind === "agent.run.context" &&
                    value &&
                    typeof value === "object" &&
                    "captureBaseline" in value &&
                    value.captureBaseline === true
                ) {
                    await this.heads.updateOne(
                        { ...where, baselineSequence: null },
                        { $set: { baselineSequence: item.sequence } },
                    );
                }
                return item;
            })
            .catch(async () => {
                await this.gap(owner, conversationId, reserved);
            })
            .finally(() => {
                this.pending--;
            });
        this.tail = work;
        return await work;
    }
    private async gap(owner: string, conversationId: string, reserved = false) {
        const existing = await this.heads.findOne({ scope: this.scope, owner, conversationId });
        if (existing) {
            headSchema.parse(existing);
        }
        await this.heads.updateOne(
            { scope: this.scope, owner, conversationId },
            {
                $inc: { failures: 1, sequence: reserved ? 0 : 1 },
                $setOnInsert: { scope: this.scope, owner, conversationId, bytes: 0, baselineSequence: null },
            },
            { upsert: true },
        );
    }
    async list(owner: string, input: EvidencePageInput) {
        const where = { scope: this.scope, owner, conversationId: input.conversationId };
        const storedHead = await this.heads.findOne(where);
        const head = storedHead ? headSchema.parse(storedHead) : null,
            through = Math.min(input.through ?? head?.sequence ?? 0, head?.sequence ?? 0);
        const limit = input.limit ?? 30;
        const rows = await this.indexes
            .find({ ...where, sequence: { $gt: input.after ?? 0, $lte: through } }, { maxTimeMS: 5000 })
            .sort({ sequence: 1 })
            .limit(limit + 1)
            .toArray();
        const count = await this.indexes.countDocuments({ ...where, sequence: { $lte: through } }, { maxTimeMS: 5000 });
        const items = await Promise.all(
            rows.slice(0, limit).map(async (row) => {
                const record = await this.records.get(owner, row.id);
                if (!record || record.conversationId !== input.conversationId) {
                    throw new Error("Diagnostic index mismatch");
                }
                return evidenceSchema.parse(record);
            }),
        );
        return {
            items,
            nextCursor: rows.length > limit ? items.at(-1)!.sequence : null,
            through,
            gaps: through - count,
            baselineCaptured: head?.baselineSequence != null && head.baselineSequence <= through,
        };
    }
    async verifyReference(owner: string, conversationId: string, id: string, digest: string) {
        if (typeof id !== "string") {
            throw new Error("Invalid checkpoint reference identity");
        }
        const stored = await this.records.get(owner, id);
        const value = stored ? evidenceSchema.parse(stored) : null;
        if (!value || value.conversationId !== conversationId || value.digest !== digest) {
            throw new Error("Checkpoint fragment binding mismatch");
        }
    }
    async part(owner: string, input: EvidencePartInput) {
        const stored = await this.records.get(owner, input.evidenceId);
        const record = stored ? evidenceSchema.parse(stored) : null;
        if (!record || record.conversationId !== input.conversationId || input.part >= record.parts) {
            return null;
        }
        const content = await this.blobs.read(owner, record.digest, input.part);
        return content === null
            ? null
            : {
                  evidenceId: record.id,
                  part: input.part,
                  total: record.parts,
                  encoding: "utf8-json" as const,
                  content,
                  digest: sha(content),
              };
    }
    feedback(owner: string, conversationId: string, cursor?: string, limit?: number) {
        return this.resources.feedback(owner, conversationId, cursor, limit);
    }
    saveFeedback(owner: string, input: Feedback) {
        return this.resources.saveFeedback(owner, input);
    }
    saveExport(owner: string, input: ExportManifest) {
        return this.resources.saveExport(owner, input);
    }
    export(owner: string, conversationId: string, id: string) {
        return this.resources.export(owner, conversationId, id);
    }
}

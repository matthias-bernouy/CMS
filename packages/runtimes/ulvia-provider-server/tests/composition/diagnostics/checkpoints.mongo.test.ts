import { executionStores } from "../../../src/runtime/instances/composition/execution/stores/resources";
import type { ExecutionBudgets } from "../../../src/runtime/instances/composition/execution/accounting/budgets";
import { expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { randomBytes } from "node:crypto";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import type { AgentRecord } from "@bernouy/agents";
import { createEnvelopeSecretCrypto } from "../../../src/runtime/stores/envelopeCrypto";
import { MongoAgentDiagnostics } from "../../../src/runtime/instances/composition/execution/stores/diagnostics/store";
import { PrivateRecords } from "../../../src/runtime/instances/composition/execution/stores/private";
import { conversationArchive } from "../../../src/runtime/instances/composition/execution/stores/history/conversations";
import { CheckpointFragments } from "../../../src/runtime/instances/composition/execution/stores/diagnostics/checkpoints";
const native = process.env.ULVIA_DIAGNOSTICS_TEST_MONGO ? test : test.skip;
native(
    "checkpoint fragments reconstruct exact state, reuse retained content after reopening, and reject foreign references",
    async () => {
        const mongo = new MongoClient(process.env.ULVIA_DIAGNOSTICS_TEST_MONGO!);
        await mongo.connect();
        const db = mongo.db(`checkpoint_fragments_${crypto.randomUUID().replaceAll("-", "")}`);
        try {
            const fields = await createFieldCrypto(
                "default",
                await createEnvelopeSecretCrypto(db, {
                    activeKeyId: "fixture",
                    keysHex: { fixture: randomBytes(32).toString("hex") },
                    rotateOnStart: false,
                }),
                db,
            );
            const archive = new MongoAgentDiagnostics(db, fields, "instance", async () => {});
            await archive.init();
            const fragments = new CheckpointFragments(db, "instance", archive);
            await fragments.init();
            const id = crypto.randomUUID();
            const record = {
                owner: "owner",
                conversation: {
                    id,
                    revision: 1,
                    title: "Exact state",
                    createdAt: "now",
                    updatedAt: "now",
                    messages: [{ role: "user", text: "x".repeat(80000) }],
                    runs: [],
                },
                checkpoint: newTaskCheckpoint(true),
                contextJson: null,
                lease: null,
            } as AgentRecord;
            record.checkpoint!.observations.push({
                executionId: "execution:1",
                code: "changeOnce()",
                output: "Exact persisted result",
            });
            const first = await fragments.snapshot(record);
            const head = await db.collection("agent_diagnostic_heads").findOne({ conversationId: id });
            const reopened = new CheckpointFragments(db, "instance", archive);
            await reopened.init();
            const same = await reopened.snapshot(record);
            expect(same).toEqual(first);
            expect(await db.collection("agent_diagnostic_heads").findOne({ conversationId: id })).toEqual(head);
            const read = async (ref: { evidenceId: string; digest: string }) => {
                let content = "";
                for (let part = 0; ; part++) {
                    const value = await archive.part("owner", { conversationId: id, evidenceId: ref.evidenceId, part });
                    expect(value).not.toBeNull();
                    content += value!.content;
                    if (part + 1 === value!.total) {
                        break;
                    }
                }
                return JSON.parse(content).value;
            };
            expect(await read(first.conversation.messages[0]!)).toEqual(record.conversation.messages[0]);
            expect(await read(first.checkpoint!.observations[0]!)).toEqual(record.checkpoint!.observations[0]);
            record.conversation.revision++;
            record.checkpoint!.observations.push({ review: "Verified independently" });
            const next = await reopened.snapshot(record);
            expect(next.checkpoint!.observations[0]).toEqual(first.checkpoint!.observations[0]);
            expect((await db.collection("agent_diagnostic_heads").findOne({ conversationId: id }))!.sequence).toBe(
                head!.sequence + 1,
            );
            const other = await reopened.snapshot({ ...record, owner: "other" });
            expect(other.conversation.messages[0]?.evidenceId).not.toBe(first.conversation.messages[0]?.evidenceId);
            await db
                .collection("agent_checkpoint_fragments")
                .updateOne(
                    { owner: "owner", evidenceId: first.conversation.messages[0]!.evidenceId },
                    { $set: { evidenceId: other.conversation.messages[0]!.evidenceId } },
                );
            const corrupt = new CheckpointFragments(db, "instance", archive);
            await expect(corrupt.snapshot(record)).rejects.toThrow("binding mismatch");
            await db
                .collection("agent_checkpoint_fragments")
                .updateOne(
                    { scope: "instance", owner: "owner", digest: first.conversation.messages[0]!.digest },
                    { $set: { evidenceId: first.conversation.messages[0]!.evidenceId } },
                );
            expect(await corrupt.snapshot(record)).toEqual(next);
            const foreignArchive = new MongoAgentDiagnostics(db, fields, "other-instance", async () => {});
            await foreignArchive.init();
            expect(
                await foreignArchive.part("owner", {
                    conversationId: id,
                    evidenceId: first.conversation.messages[0]!.evidenceId,
                    part: 0,
                }),
            ).toBeNull();
            const foreignFragments = new CheckpointFragments(db, "other-instance", foreignArchive);
            await foreignFragments.init();
            const foreign = await foreignFragments.snapshot(record);
            expect(foreign.conversation.messages[0]!.evidenceId).not.toBe(first.conversation.messages[0]!.evidenceId);
            await expect(
                foreignArchive.verifyReference(
                    "owner",
                    id,
                    first.conversation.messages[0]!.evidenceId,
                    first.conversation.messages[0]!.digest,
                ),
            ).rejects.toThrow("binding mismatch");
            let denyWindow = true;
            const archiveWindow = await conversationArchive(db, fields, "instance", {
                source: async () => "source",
                hold: async () => {
                    if (denyWindow) {
                        throw new Error("finite quota");
                    }
                },
            } as unknown as ExecutionBudgets);
            await expect(archiveWindow(record)).rejects.toThrow("finite quota");
            expect(await db.collection("agent_conversation_windows").countDocuments({})).toBe(0);
            denyWindow = false;
            await archiveWindow(record);
            await archiveWindow(record);
            const windows = new PrivateRecords(db, "agent_conversation_windows", "instance", fields);
            const windowId = `${id}:${record.conversation.revision}`;
            expect(await windows.get("owner", windowId)).toEqual(record.conversation);
            expect(await windows.get("other", windowId)).toBeNull();
            expect(
                await new PrivateRecords(db, "agent_conversation_windows", "foreign", fields).get("owner", windowId),
            ).toBeNull();
            expect(await db.collection("agent_conversation_windows").countDocuments({})).toBe(1);
            const second = structuredClone(record);
            second.conversation.revision += 1;
            await archiveWindow(second);
            const firstPage = await archiveWindow.read("owner", id);
            expect(firstPage.nextCursor).not.toBeNull();
            const lastPage = await archiveWindow.read("owner", id, firstPage.nextCursor!);
            expect(lastPage.nextCursor).toBeNull();
            expect(new Set([firstPage.window?.revision, lastPage.window?.revision])).toEqual(
                new Set([record.conversation.revision, second.conversation.revision]),
            );
            expect((await archiveWindow.read("other", id)).window).toBeNull();
            expect((await archiveWindow.read("owner", crypto.randomUUID())).window).toBeNull();
            expect(await archiveWindow.get("other", id, record.conversation.revision)).toBeNull();
            const releases: string[] = [];
            let reserved = true;
            const stores = await executionStores(db, fields, "instance", {
                source: async () => "source",
                hold: async (_owner: string, id: string) => ({ id, reserved }),
                settled: async (ticket: { id: string }) => {
                    releases.push(ticket.id);
                },
            } as unknown as ExecutionBudgets);
            const attempt = structuredClone(record);
            attempt.conversation.messages = [];
            attempt.checkpoint = null;
            attempt.conversation.runs = [
                {
                    id: crypto.randomUUID(),
                    state: "running",
                    steps: 0,
                    usage: { input: 0, output: 0 },
                    usageUncertain: false,
                    error: null,
                    events: [],
                },
            ];
            const expected = attempt.conversation.revision - 1;
            expect(await stores.agents.replace(attempt, expected, "admission")).toBe(false);
            expect(releases).toEqual(["agent-run:" + attempt.conversation.runs[0]!.id]);
            reserved = false;
            attempt.conversation.runs[0]!.id = crypto.randomUUID();
            expect(await stores.agents.replace(attempt, expected, "admission")).toBe(false);
            expect(releases).toHaveLength(1);
            // A host-approved larger allocation admits new evidence without deleting existing gaps or rows.
            await db
                .collection("agent_diagnostic_heads")
                .updateOne(
                    { scope: "instance", owner: "owner", conversationId: id },
                    { $set: { bytes: 32 * 1024 ** 2 } },
                );
            await archive.capture("owner", id, null, "new", { preserved: true });
            await db
                .collection("agent_diagnostic_heads")
                .updateOne(
                    { scope: "instance", owner: "owner", conversationId: id },
                    { $set: { bytes: 512 * 1024 ** 2, sequence: 16384 } },
                );
            const continuing = await archive.capture("owner", id, null, "unbounded", { beyondOldLimits: true });
            expect(continuing?.sequence).toBe(16385);
            expect(
                (await db
                    .collection("agent_diagnostic_heads")
                    .findOne({ scope: "instance", owner: "owner", conversationId: id }))!.bytes,
            ).toBeGreaterThan(32 * 1024 ** 2);
        } finally {
            await db.dropDatabase();
            await mongo.close();
        }
    },
    30000,
);

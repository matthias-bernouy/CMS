import { NOOP_LOGGER } from "@bernouy/logging";
import { runWithTraceContext } from "@bernouy/logging/tracing";
import { composeDiagnostics } from "../../../src/runtime/instances/composition/execution/stores/diagnostics/composition";
import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { MongoClient } from "mongodb";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { createEnvelopeSecretCrypto } from "../../../src/runtime/stores/envelopeCrypto";
import { MongoAgentDiagnostics } from "../../../src/runtime/instances/composition/execution/stores/diagnostics/store";
import { sha } from "../../../src/runtime/instances/composition/execution/stores/diagnostics/blobs";
import { redactEvidence } from "../../../src/runtime/instances/composition/execution/stores/diagnostics/redact";
const native = process.env.ULVIA_DIAGNOSTICS_TEST_MONGO ? test : test.skip;
native(
    "encrypted evidence survives reopening, pages by watermark, redacts credentials and refuses foreign owners",
    async () => {
        const mongo = new MongoClient(process.env.ULVIA_DIAGNOSTICS_TEST_MONGO!, { monitorCommands: true });
        const commands: string[] = [];
        mongo.on("commandStarted", (event) => commands.push(event.commandName));
        await mongo.connect();
        const db = mongo.db(`agent_diagnostics_${crypto.randomUUID().replaceAll("-", "")}`);
        try {
            const cryptoConfig = {
                activeKeyId: "instance",
                keysHex: { instance: randomBytes(32).toString("hex") },
                rotateOnStart: false,
            };
            const fields = await createFieldCrypto("default", await createEnvelopeSecretCrypto(db, cryptoConfig), db);
            let reservations = 0;
            const archive = new MongoAgentDiagnostics(
                db,
                fields,
                "instance",
                async () => {
                    reservations++;
                },
                128 * 1024 ** 2,
            );
            await archive.init();
            const conversationId = crypto.randomUUID(),
                runId = crypto.randomUUID(),
                owner = JSON.stringify(["instance", "user"]);
            const value = {
                prompt: "Distinct retained observation " + "世界🌍".repeat(50000),
                password: "must-never-appear",
                headers: { authorization: "Bearer private-credential" },
                inputTokens: 123,
            };
            const trace = {
                traceId: crypto.randomUUID(),
                spanId: crypto.randomUUID(),
                parentSpanId: crypto.randomUUID(),
            };
            await archive.capture(owner, conversationId, runId, "inference.request", value, trace);
            const first = await archive.list(owner, { conversationId, limit: 1 });
            expect(first.items).toHaveLength(1);
            expect(first.gaps).toBe(0);
            expect(first.items[0]).toMatchObject({
                redacted: true,
                traceId: trace.traceId,
                invocationId: trace.spanId,
            });
            commands.length = 0;
            await archive.list(owner, { conversationId, limit: 50 });
            const listOperations = commands.length;
            commands.length = 0;
            await archive.part(owner, { conversationId, evidenceId: first.items[0]!.id, part: 0 });
            const partOperations = commands.length;
            expect(listOperations).toBe(4);
            expect(partOperations).toBe(2);
            console.log(
                JSON.stringify({
                    diagnosticStoreOperations: { oneItemList: listOperations, onePartRead: partOperations },
                    maximumPage: 50,
                }),
            );
            const blobCount = await db.collection("agent_diagnostic_blobs").countDocuments({});
            await archive.capture(owner, conversationId, runId, "inference.request", value, trace);
            expect(await db.collection("agent_diagnostic_blobs").countDocuments({})).toBe(blobCount);
            const frozen = await archive.list(owner, { conversationId, through: first.through, limit: 50 });
            expect(frozen.items).toHaveLength(1);
            const second = await archive.list(owner, { conversationId, after: first.items[0]!.sequence, limit: 1 });
            expect(second.items).toHaveLength(1);
            const reopened = new MongoAgentDiagnostics(db, fields, "instance", async () => {});
            const evidence = first.items[0]!;
            let content = "";
            for (let part = 0; part < evidence.parts; part++) {
                const item = await reopened.part(owner, { conversationId, evidenceId: evidence.id, part });
                expect(item).not.toBeNull();
                expect(sha(item!.content)).toBe(item!.digest);
                content += item!.content;
            }
            expect(sha(content)).toBe(evidence.digest);
            expect(JSON.parse(content)).toEqual(redactEvidence(value).value);
            expect(content).not.toContain("must-never-appear");
            expect(content).not.toContain("private-credential");
            expect(content).toContain("123");
            expect(await reopened.part("foreign", { conversationId, evidenceId: evidence.id, part: 0 })).toBeNull();
            expect(
                await reopened.part(owner, { conversationId: crypto.randomUUID(), evidenceId: evidence.id, part: 0 }),
            ).toBeNull();
            expect((await reopened.list("foreign", { conversationId })).items).toHaveLength(0);
            const stored = await db.collection("agent_diagnostic_blobs").find({}).toArray();
            expect(JSON.stringify(stored)).not.toContain("Distinct retained observation");
            const denied = new MongoAgentDiagnostics(db, fields, "instance", async () => {
                throw new Error("Quota refused");
            });
            await denied.capture(owner, conversationId, runId, "missing", {});
            expect((await archive.list(owner, { conversationId })).gaps).toBe(1);
            expect((await archive.list(owner, { conversationId, through: first.through })).gaps).toBe(0);
            expect(reservations).toBe(2);
            expect(first.baselineCaptured).toBe(false);
            await archive.capture(owner, conversationId, runId, "agent.run.context", { captureBaseline: true });
            expect((await archive.list(owner, { conversationId })).baselineCaptured).toBe(true);
            expect((await archive.list(owner, { conversationId, through: first.through })).baselineCaptured).toBe(
                false,
            );
            const feedback = {
                id: crypto.randomUUID(),
                conversationId,
                runId,
                observedRevision: 1,
                rating: "failure" as const,
                comment: "Reproduce failure",
                expected: "Finish",
                createdAt: new Date().toISOString(),
            };
            const beforeFeedback = reservations;
            await archive.saveFeedback(owner, feedback);
            await archive.saveFeedback(owner, feedback);
            expect((await archive.feedback(owner, conversationId)).items).toHaveLength(1);
            expect(reservations - beforeFeedback).toBe(3);
            const counter = db.collection("agent_diagnostic_resource_limits");
            await counter.updateOne({ conversationId }, { $set: { feedback: 512 } });
            await expect(archive.saveFeedback(owner, { ...feedback, id: crypto.randomUUID() })).rejects.toThrow(
                "Diagnostic resource allocation exhausted",
            );
            expect((await archive.feedback(owner, conversationId)).items).toHaveLength(1);
            const heads = db.collection("agent_diagnostic_heads"),
                beforeFailure = await heads.findOne({ conversationId });
            const put = archive.blobs.put.bind(archive.blobs),
                failedValue = { fault: "Interrupted after blob persistence" };
            archive.blobs.put = async (...args) => {
                await put(...args);
                throw new Error("Injected interrupted capture");
            };
            await archive.capture(owner, conversationId, runId, "fault", failedValue);
            archive.blobs.put = put;
            const afterFailure = await heads.findOne({ conversationId });
            expect(afterFailure!.bytes - beforeFailure!.bytes).toBe(Buffer.byteLength(JSON.stringify(failedValue)));
            const blobCountBeforeRefusal = await db.collection("agent_diagnostic_blobs").countDocuments({});
            await heads.updateOne({ conversationId }, { $set: { bytes: 128 * 1024 ** 2 } });
            await archive.capture(owner, conversationId, runId, "quota", { distinct: "Must not write another blob" });
            expect(await db.collection("agent_diagnostic_blobs").countDocuments({})).toBe(blobCountBeforeRefusal);
            const diagnostic = await composeDiagnostics(
                { db, fieldCrypto: fields, logger: NOOP_LOGGER } as never,
                "instance",
                { source: async () => "source", hold: async () => {} } as never,
                true,
                128 * 1024 ** 2,
            );
            const tracedConversation = crypto.randomUUID();
            const capture = diagnostic.bind({
                owner,
                conversation: { id: tracedConversation, runs: [{ id: runId }] },
                contextJson: JSON.stringify({ context: { contractVersion: "2.1.0", trace } }),
            } as never)!;
            await runWithTraceContext({ traceId: crypto.randomUUID(), spanId: crypto.randomUUID() }, () =>
                capture("restored", {}),
            );
            const child = { traceId: trace.traceId, spanId: crypto.randomUUID(), parentSpanId: trace.spanId };
            await runWithTraceContext(child, () => capture("child", {}));
            const traced = await diagnostic.archive.list(owner, { conversationId: tracedConversation });
            expect(traced.items[0]).toMatchObject({ traceId: trace.traceId, invocationId: trace.spanId });
            expect(traced.items[1]).toMatchObject({
                traceId: trace.traceId,
                invocationId: child.spanId,
                parentInvocationId: trace.spanId,
            });
            await heads.updateOne({ conversationId }, { $unset: { baselineSequence: "" } });
            const malformed = await heads.findOne({ conversationId });
            await expect(archive.list(owner, { conversationId })).rejects.toThrow();
            await expect(archive.capture(owner, conversationId, runId, "invalid", {})).rejects.toThrow();
            expect(await heads.findOne({ conversationId })).toEqual(malformed);
        } finally {
            await db.dropDatabase();
            await mongo.close();
        }
    },
    30000,
);

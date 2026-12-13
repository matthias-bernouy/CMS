import { expect, test } from "bun:test";
import { randomBytes, createHash } from "node:crypto";
import { resolve } from "node:path";
import { MongoClient } from "mongodb";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { ResourceQuotas, resourceNames } from "@bernouy/resource-quotas";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import { MongoSystemJobs } from "@bernouy/system-jobs/mongo";
import type { Job } from "@bernouy/system-jobs";
import type { ResourceVector } from "@bernouy/resource-quotas";
import { createEnvelopeSecretCrypto } from "../../../src/runtime/stores/envelopeCrypto";
import { PrivateRecords } from "../../../src/runtime/instances/composition/execution/stores/private";
import { piStateWriter } from "../../../src/runtime/instances/composition/execution/agent/engines/pi/state";
import type { PiState } from "../../../src/runtime/instances/composition/execution/agent/engines/pi/state";
import { piReceiptRetention } from "../../../src/runtime/instances/composition/execution/agent/engines/piRetention";
import { compactReceipt } from "../../../src/runtime/instances/composition/execution/accounting/retention/receipts";
import type { ExecutionBudgets } from "../../../src/runtime/instances/composition/execution/accounting/budgets";
import { harness } from "../pi/harness";
const native = process.env.ULVIA_RUN_PI_MONGO === "1" ? test : test.skip;
native(
    "committed Pi results release receipt capacity without double metering, replay or clearing unknown work",
    async () => {
        const root = resolve(import.meta.dir, "../../../../../../artifacts/agent-system");
        const config = process.env.ULVIA_PI_TEST_MONGO
                ? { mongoUrl: process.env.ULVIA_PI_TEST_MONGO }
                : await Bun.file(`${root}/pi/allocation.json`).json(),
            mongo = new MongoClient(config.mongoUrl);
        await mongo.connect();
        const db = mongo.db(`pi_receipts_test_${crypto.randomUUID().replaceAll("-", "")}`);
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
            const owner = { instanceId: "instance", installationId: "provider" },
                source = JSON.stringify(["instance", "site", "provider"]),
                size = 1024 ** 2;
            const limits = {
                ...Object.fromEntries(resourceNames.map((name) => [name, 1000000000])),
                "llm.eventBytes": 13 * size,
            } as ResourceVector;
            const quotas = new ResourceQuotas({
                instanceId: "instance",
                store: new MongoQuotaStore(db),
                now: Date.now,
                authority: {
                    source: async (value) => {
                        if (value.instanceId !== owner.instanceId || value.installationId !== owner.installationId) {
                            throw new Error("Foreign owner");
                        }
                    },
                    administration: async () => {},
                    policy: async () => {},
                    usage: async () => {},
                    settlement: async () => {},
                },
            });
            const allocation = {
                revision: 1,
                enabled: true,
                limits,
                currency: "USD",
                maxReservations: 64,
                retainedPeriods: 2,
                period: "utc-calendar-month" as const,
            };
            await quotas.initialize(allocation, { revision: 1, enabled: true, limits });
            const jobs = new MongoSystemJobs(db, fields, "instance");
            await jobs.init();
            const { state } = harness([]);
            state.entries = [SessionManager.inMemory("/workspace").getHeader()!];
            const originals: Job[] = [];
            for (let index = 0; index < 13; index++) {
                const id = crypto.randomUUID(),
                    inputDigest = createHash("sha256").update("{}").digest("hex"),
                    now = new Date().toISOString();
                const job: Job = {
                    id,
                    owner: source,
                    kind: "llm.requests",
                    revision: 1,
                    state: index === 12 ? "uncertain" : "succeeded",
                    createdAt: now,
                    updatedAt: now,
                    deadlineAt: new Date(Date.now() + 60000).toISOString(),
                    inputDigest,
                    inputJson: "{}",
                    contextJson: "{}",
                    outputJson:
                        index === 12
                            ? null
                            : JSON.stringify({
                                  text: '{"text":"applied","tool":null}',
                                  usage: { input: 13, output: 3 },
                              }),
                    error: index === 12 ? { code: "OUTCOME_UNCERTAIN", message: "Unknown" } : null,
                };
                await jobs.insert(job);
                originals.push(job);
                await quotas.reserve({
                    owner,
                    id: `inference:${id}`,
                    jobId: id,
                    epoch: 1,
                    deadline: Date.now() + 60000,
                    amounts: {
                        "llm.eventBytes": size,
                        "llm.active": 1,
                        "llm.inputTokens": 100,
                        "llm.outputTokens": 100,
                    },
                });
                if (index === 12) {
                    await quotas.markUnknown(owner, `inference:${id}`);
                    continue;
                }
                await quotas.settleRetaining(
                    owner,
                    `inference:${id}`,
                    { "llm.inputTokens": 13, "llm.outputTokens": 3 },
                    { "llm.eventBytes": size },
                );
                const toolId = `pi_${id.replaceAll("-", "")}`;
                state.entries.push(
                    { type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: toolId }] } },
                    { type: "message", message: { role: "toolResult", toolCallId: toolId } },
                );
            }
            const before = await quotas.usage();
            expect(before.reserved["llm.eventBytes"]).toBe(13 * size);
            await expect(
                quotas.reserve({
                    owner,
                    id: "extra",
                    jobId: "extra",
                    epoch: 1,
                    deadline: Date.now() + 60000,
                    amounts: { "llm.eventBytes": size },
                }),
            ).rejects.toThrow();
            const budgets = {
                settled: async (
                    ticket: { owner: typeof owner; id: string },
                    actual: Partial<ResourceVector>,
                    retained: Partial<ResourceVector>,
                ) => {
                    await quotas.settleRetaining(ticket.owner, ticket.id, actual, retained);
                },
                retainReceipt: async (_source: string, id: string, keep: Partial<ResourceVector>) => {
                    await quotas.settleRetaining(owner, id, {}, keep);
                },
                compacted: async (_source: string, ids: string[], target: string) => {
                    await quotas.consolidateRetained(owner, ids, target);
                },
            } as unknown as ExecutionBudgets;
            const records = new PrivateRecords<PiState>(db, "pi_journal", "instance", fields, 4 * size);
            await records.init();
            await records.insert("user", "conversation", state.revision, state);
            const retain = piReceiptRetention((id) => compactReceipt(jobs, budgets, source, id, "pi:conversation"));
            const write = piStateWriter(records, "user", "conversation", state, retain);
            await write();
            await write();
            await write();
            const after = await quotas.usage();
            expect(after.settled).toEqual(before.settled);
            expect(after.reserved["llm.eventBytes"]).toBe(size + 12 * 4096);
            expect(after.reserved["llm.active"]).toBe(1);
            expect(after.unresolved).toBe(true);
            for (const original of originals.slice(0, 12)) {
                const current = await jobs.get(source, original.id);
                expect(current?.inputDigest).toBe(original.inputDigest);
                expect(JSON.parse(current!.outputJson!)).toMatchObject({
                    retained: false,
                    usage: { input: 13, output: 3 },
                });
            }
            await compactReceipt(jobs, budgets, source, originals[0]!.id, "pi:conversation");
            await compactReceipt(jobs, budgets, source, originals[12]!.id, "pi:conversation");
            expect(await jobs.get(source, originals[12]!.id)).toEqual(originals[12]);
            expect((await quotas.usage()).reserved).toEqual(after.reserved);
            expect((await quotas.usage()).settled).toEqual(before.settled);
            await compactReceipt(
                jobs,
                budgets,
                JSON.stringify(["instance", "site", "foreign-provider"]),
                originals[0]!.id,
                "foreign",
            );
            expect((await quotas.usage()).reserved).toEqual(after.reserved);
            expect((await records.get("user", "conversation"))?.entries).toEqual(state.entries);
            await quotas.reserve({
                owner,
                id: "extra",
                jobId: "extra",
                epoch: 1,
                deadline: Date.now() + 60000,
                amounts: { "llm.eventBytes": size },
            });
        } finally {
            await db.dropDatabase();
            await mongo.close();
        }
    },
    30000,
);

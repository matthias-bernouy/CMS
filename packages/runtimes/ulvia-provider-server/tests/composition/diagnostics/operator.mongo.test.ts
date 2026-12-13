import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { MongoClient } from "mongodb";
import { NOOP_LOGGER } from "@bernouy/logging";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import type { ProviderInstanceRegistry, ProviderInstanceCredentials } from "@bernouy/ulvia-provider";
import type { AgentRecord } from "@bernouy/agents";
import { createEnvelopeSecretCrypto } from "../../../src/runtime/stores/envelopeCrypto";
import { instanceDatabaseName } from "../../../src/runtime/stores/storageRoots";
import { operatorAgentDiagnostics } from "../../../src/runtime/gateway/operator/agents";
import { PrivateRecords } from "../../../src/runtime/instances/composition/execution/stores/private";
import { MongoAgentDiagnostics } from "../../../src/runtime/instances/composition/execution/stores/diagnostics/store";
const native = process.env.ULVIA_DIAGNOSTICS_TEST_MONGO ? test : test.skip;
native(
    "operator reads keep exact instance and owner binding, paginate summaries and never initialize missing state",
    async () => {
        const mongo = new MongoClient(process.env.ULVIA_DIAGNOSTICS_TEST_MONGO!);
        await mongo.connect();
        const storageKey = `diag-${crypto.randomUUID().replaceAll("-", "")}`,
            db = mongo.db(instanceDatabaseName(storageKey));
        const id = `instance:${crypto.randomUUID()}`,
            key = randomBytes(32).toString("hex");
        let enabled = true;
        try {
            const fields = await createFieldCrypto(
                "default",
                await createEnvelopeSecretCrypto(db, {
                    activeKeyId: "instance",
                    keysHex: { instance: key },
                    rotateOnStart: false,
                }),
                db,
            );
            const records = new PrivateRecords<AgentRecord>(
                db,
                "agent_conversations",
                id,
                fields,
                2 * 1024 ** 2,
                ({ conversation: c }) => ({
                    id: c.id,
                    title: c.title,
                    revision: c.revision,
                    createdAt: c.createdAt,
                    updatedAt: c.updatedAt,
                }),
            );
            await records.init();
            const owner = JSON.stringify([id, "human"]),
                now = new Date().toISOString(),
                ids = [crypto.randomUUID(), crypto.randomUUID()];
            for (const conversationId of ids) {
                await records.insert(owner, conversationId, 1, {
                    owner,
                    conversation: {
                        id: conversationId,
                        title: "Private Bearer synthetic-credential",
                        revision: 1,
                        createdAt: now,
                        updatedAt: now,
                        messages: [{ role: "user", text: "Inspect the synthetic fixture" }],
                        runs: [],
                    },
                    checkpoint: null,
                    contextJson: null,
                    lease: null,
                });
            }
            const archive = new MongoAgentDiagnostics(db, fields, id, async () => {});
            await archive.init();
            await archive.capture(owner, ids[0]!, null, "fixture", { value: "actual retained bytes" });
            const instances = {
                get: async (value: string) => (value === id ? { id, status: "ready", storageKey } : null),
            } as unknown as Pick<ProviderInstanceRegistry, "get">;
            const credentials = {
                read: async (value: string) => (enabled && value === id ? { kekHex: key } : null),
            } as unknown as Pick<ProviderInstanceCredentials, "read">;
            const operator = operatorAgentDiagnostics(mongo, instances, credentials, NOOP_LOGGER);
            const first = await operator.conversations(id, { limit: 1 });
            expect(first.items).toHaveLength(1);
            expect(first.items[0]?.title).toBe("Private Bearer [REDACTED]");
            expect(first.nextCursor).not.toBeNull();
            const second = await operator.conversations(id, { limit: 1, cursor: first.nextCursor! });
            expect(second.items).toHaveLength(1);
            expect(second.nextCursor).toBeNull();
            expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
            const target = { conversationId: ids[0]!, ownerRef: owner };
            const before = await db.listCollections().toArray();
            expect((await operator.conversation(id, ids[0]!, owner)).conversation.messages[0]!.text).toBe(
                "Inspect the synthetic fixture",
            );
            const evidence = await operator.list(id, target);
            expect(evidence.items).toHaveLength(1);
            const part = await operator.part(id, { ...target, evidenceId: evidence.items[0]!.id, part: 0 });
            expect(JSON.parse(part.content).value).toBe("actual retained bytes");
            expect((await db.listCollections().toArray()).map((x) => x.name).sort()).toEqual(
                before.map((x) => x.name).sort(),
            );
            await expect(operator.list(id, { ...target, ownerRef: JSON.stringify([id, "foreign"]) })).rejects.toThrow(
                "NOT_FOUND",
            );
            await expect(operator.list("foreign", target)).rejects.toThrow("NOT_FOUND");
            enabled = false;
            await expect(operator.list(id, target)).rejects.toThrow("CORE_UNAVAILABLE");
        } finally {
            await db.dropDatabase();
            await mongo.close();
        }
    },
    30000,
);

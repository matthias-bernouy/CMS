import { ObjectId } from "mongodb";
import type { MongoClient } from "mongodb";
import type { ProviderInstanceRegistry, ProviderInstanceCredentials } from "@bernouy/ulvia-provider";
import type { Logger } from "@bernouy/logging";
import { AgentError, parseAgentRecord } from "@bernouy/agents";
import type { AgentOperatorServices } from "@bernouy/agents/diagnostics/operator";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { instanceDatabaseName } from "../../stores/storageRoots";
import { createEnvelopeSecretCrypto } from "../../stores/envelopeCrypto";
import { MongoAgentDiagnostics } from "../../instances/composition/execution/stores/diagnostics/store";
import { redactEvidence } from "../../instances/composition/execution/stores/diagnostics/redact";
/** Host-only reader. No instance runtime, worker or missing encryption state is initialized. */
export function operatorAgentDiagnostics(
    mongo: Pick<MongoClient, "db">,
    instances: Pick<ProviderInstanceRegistry, "get">,
    credentials: Pick<ProviderInstanceCredentials, "read">,
    logger: Logger,
): NonNullable<AgentOperatorServices["agentOperator"]> {
    const open = async (instanceId: string) => {
        const instance = await instances.get(instanceId);
        if (instance?.status !== "ready") {
            throw new AgentError("NOT_FOUND");
        }
        const keys = await credentials.read(instanceId);
        if (!keys) {
            throw new AgentError("CORE_UNAVAILABLE");
        }
        const db = mongo.db(instanceDatabaseName(instance.storageKey));
        if (!(await db.collection("system_keys").findOne({ _id: "field_index" as never }))) {
            throw new AgentError("CORE_UNAVAILABLE");
        }
        const crypto = await createFieldCrypto(
            "default",
            await createEnvelopeSecretCrypto(db, {
                activeKeyId: "instance",
                keysHex: { instance: keys.kekHex },
                rotateOnStart: false,
            }),
            db,
        );
        return {
            db,
            crypto,
            archive: new MongoAgentDiagnostics(db, crypto, instanceId, async () => {
                throw new Error("Operator reads cannot capture");
            }),
        };
    };
    const owned = async (instanceId: string, conversationId: string, ownerRef: string) => {
        let owner: unknown;
        try {
            owner = JSON.parse(ownerRef);
        } catch {
            throw new AgentError("INVALID_INPUT");
        }
        if (!Array.isArray(owner) || owner.length !== 2 || owner[0] !== instanceId || typeof owner[1] !== "string") {
            throw new AgentError("NOT_FOUND");
        }
        const source = await open(instanceId);
        const where = { scope: instanceId, owner: ownerRef, id: conversationId };
        if (
            !(await source.db
                .collection("agent_conversations")
                .findOne(where, { projection: { _id: 1 }, maxTimeMS: 5000 }))
        ) {
            throw new AgentError("NOT_FOUND");
        }
        const load = async () => {
            const row = await source.db.collection("agent_conversations").findOne(where, { maxTimeMS: 5000 });
            if (!row) {
                throw new AgentError("NOT_FOUND");
            }
            const decoded = JSON.parse(await source.crypto.decrypt(row.payload));
            if (JSON.stringify(decoded.binding) !== JSON.stringify([instanceId, ownerRef, conversationId])) {
                throw new Error("Operator conversation binding mismatch");
            }
            const record = parseAgentRecord(decoded.value);
            if (record.owner !== ownerRef || record.conversation.id !== conversationId) {
                throw new Error("Operator identity mismatch");
            }
            return record;
        };
        return { ...source, load };
    };
    const audit = (instanceId: string, conversationId: string | undefined, action: string) =>
        logger.info("agents.operator.read", {
            instanceId,
            ...(conversationId ? { conversationId } : {}),
            action,
            actorKind: "cluster-operator",
        });
    return {
        async feedback(instanceId, input) {
            const source = await owned(instanceId, input.conversationId, input.ownerRef);
            const result = await source.archive.feedback(
                input.ownerRef,
                input.conversationId,
                input.cursor,
                input.limit,
            );
            audit(instanceId, input.conversationId, "feedback.list");
            return result;
        },
        async conversations(instanceId, input) {
            if (input.cursor && !/^[a-f0-9]{24}$/u.test(input.cursor)) {
                throw new AgentError("INVALID_INPUT");
            }
            const source = await open(instanceId),
                limit = input.limit ?? 30;
            const rows = await source.db
                .collection("agent_conversations")
                .find(
                    { scope: instanceId, ...(input.cursor ? { _id: { $gt: new ObjectId(input.cursor) } } : {}) },
                    { projection: { scope: 1, owner: 1, id: 1, metadata: 1 }, maxTimeMS: 5000 },
                )
                .sort({ _id: 1 })
                .limit(limit + 1)
                .toArray();
            const items = await Promise.all(
                rows.slice(0, limit).map(async (row) => {
                    if (!row.metadata) {
                        throw new Error("Operator summary unavailable");
                    }
                    const decoded = JSON.parse(await source.crypto.decrypt(row.metadata));
                    if (
                        JSON.stringify(decoded.binding) !== JSON.stringify([instanceId, row.owner, row.id, "metadata"])
                    ) {
                        throw new Error("Operator summary binding mismatch");
                    }
                    return {
                        ...decoded.value,
                        title: (redactEvidence(decoded.value.title).value as string).slice(0, 160),
                        ownerRef: row.owner,
                    };
                }),
            );
            audit(instanceId, undefined, "conversations.list");
            return { items, nextCursor: rows.length > limit ? String(rows[limit - 1]!._id) : null };
        },
        async conversation(instanceId, id, ownerRef) {
            const source = await owned(instanceId, id, ownerRef);
            const record = await source.load();
            audit(instanceId, id, "conversations.get");
            return {
                conversation: redactEvidence(record.conversation).value as typeof record.conversation,
                checkpointJson: record.checkpoint ? JSON.stringify(redactEvidence(record.checkpoint).value) : null,
            };
        },
        async list(instanceId, { ownerRef, ...input }) {
            const source = await owned(instanceId, input.conversationId, ownerRef);
            const result = await source.archive.list(ownerRef, input);
            audit(instanceId, input.conversationId, "diagnostics.list");
            return result;
        },
        async part(instanceId, { ownerRef, ...input }) {
            const source = await owned(instanceId, input.conversationId, ownerRef);
            const result = await source.archive.part(ownerRef, input);
            audit(instanceId, input.conversationId, "diagnostics.read");
            if (!result) {
                throw new AgentError("NOT_FOUND");
            }
            return result;
        },
    };
}

import { MongoClient } from "mongodb";
import { join, resolve } from "node:path";
import { EncryptedMongoSecretStore } from "@bernouy/secret-store/mongo";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { createEnvelopeSecretCrypto } from "../../../src/runtime/stores/envelopeCrypto";
import { EncryptedInstanceCredentials } from "../../../src/runtime/authentication/EncryptedInstanceCredentials";
import { MongoInstanceCredentialStore } from "../../../src/runtime/authentication/MongoInstanceCredentialStore";
import { instanceDatabaseName } from "../../../src/runtime/stores/storageRoots";
/** Operator-only local fixture reader. It refuses to create missing encryption state or target another origin. */
export async function visualFixture() {
    const root = resolve(import.meta.dir, "../../../../../../artifacts/agent-system");
    const config = await Bun.file(join(root, "configuration.json")).json();
    const visual = await Bun.file(join(root, "visual/configuration.json")).json();
    const allocation = await Bun.file(join(root, "visual/allocation.json")).json();
    const { conversationId } = await Bun.file(join(root, "visual/design-conversation.json")).json();
    if (
        visual.origin !== "http://agent-visual.localhost:18800" ||
        visual.instanceId !== allocation.instanceId ||
        new URL(allocation.mongoUrl).pathname !== "/agent_system_v2"
    ) {
        throw new Error("This diagnostic is restricted to the visual fixture");
    }
    const mongo = new MongoClient(allocation.mongoUrl);
    await mongo.connect();
    try {
        const control = mongo.db();
        const crypto = await createEnvelopeSecretCrypto(control, {
            activeKeyId: "system-lab",
            keysHex: { "system-lab": config.kek },
            rotateOnStart: false,
        });
        const credentials = await new EncryptedInstanceCredentials(
            new MongoInstanceCredentialStore(control),
            new EncryptedMongoSecretStore({
                scopeId: "ulvia-provider-control",
                collection: control.collection("ulvia_provider_secrets"),
                secretCrypto: crypto,
            }),
        ).read(visual.instanceId);
        if (!credentials) {
            throw new Error("Fixture credential unavailable");
        }
        const instance = await control
            .collection("ulvia_provider_instances")
            .findOne({ id: visual.instanceId, cmsUrl: visual.origin });
        if (!instance) {
            throw new Error("Fixture origin mismatch");
        }
        const db = mongo.db(instanceDatabaseName(instance.storageKey));
        if (!(await db.collection("system_keys").findOne({ _id: "field_index" as never }))) {
            throw new Error("Existing field key required; no diagnostic repair is allowed");
        }
        const secret = await createEnvelopeSecretCrypto(db, {
            activeKeyId: "instance",
            keysHex: { instance: credentials.kekHex },
            rotateOnStart: false,
        });
        const fields = await createFieldCrypto("default", secret, db);
        const row = await db
            .collection("agent_conversations")
            .findOne({ scope: visual.instanceId, id: conversationId });
        if (!row) {
            throw new Error("Conversation unavailable");
        }
        const payload = JSON.parse(await fields.decrypt(row.payload));
        if (JSON.stringify(payload.binding) !== JSON.stringify([visual.instanceId, row.owner, conversationId])) {
            throw new Error("Diagnostic binding mismatch");
        }
        return { root, config, visual, mongo, db, instance, record: payload.value };
    } catch (error) {
        await mongo.close();
        throw error;
    }
}

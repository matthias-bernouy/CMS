import { z } from "@bernouy/ulvia-sdk";
import { MongoClient } from "mongodb";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { EncryptedMongoSecretStore } from "@bernouy/secret-store/mongo";
import { parseWorkspacePool } from "@bernouy/sandbox-service";
import type { WorkspacePoolState } from "@bernouy/sandbox-service";
import { parseRuntimeKekConfig } from "../../runtimeEnvKek";
import { createEnvelopeSecretCrypto } from "../../runtime/stores/envelopeCrypto";
import { instanceDatabaseName } from "../../runtime/stores/storageRoots";
import { MongoProviderInstanceRegistry } from "../../runtime/instances/MongoProviderInstanceRegistry";
import { EncryptedInstanceCredentials } from "../../runtime/authentication/EncryptedInstanceCredentials";
import { MongoInstanceCredentialStore } from "../../runtime/authentication/MongoInstanceCredentialStore";
import { PrivateRecords } from "../../runtime/instances/composition/execution/stores/private";
import { readPrivateWorkspaceFile } from "../../runtime/instances/composition/execution/accounting/workspaces/configuration";
/** Local cluster operator command. Instance actors cannot invoke it or raise its ceilings. */
const file = Bun.argv[2];
if (!file?.startsWith("/")) {
    throw new Error("An absolute private workspace allocation file is required");
}
const input = z
    .strictObject({
        format: z.literal("workspace-allocation/v1"),
        mongoUrl: z.string().max(2048),
        instanceId: z.string().min(1).max(200),
        origin: z.url().max(2048),
        expectedRevision: z.int().min(1).nullable(),
        enabled: z.boolean(),
        maximumWorkspaces: z.int().min(1).max(16),
        maximumActive: z.int().min(1).max(4),
    })
    .parse(await (await readPrivateWorkspaceFile(file, 32768)).json());
const kek = parseRuntimeKekConfig(process.env);
if (kek.rotateOnStart) {
    throw new Error("Allocation cannot rotate keys");
}
const mongo = new MongoClient(input.mongoUrl);
await mongo.connect();
try {
    const control = mongo.db();
    const instance = await new MongoProviderInstanceRegistry(control).get(input.instanceId);
    if (instance?.status !== "ready" || instance.cmsUrl !== input.origin) {
        throw new Error("Expected ready instance origin required");
    }
    const controlCrypto = await createEnvelopeSecretCrypto(control, kek);
    const credentials = await new EncryptedInstanceCredentials(
        new MongoInstanceCredentialStore(control),
        new EncryptedMongoSecretStore({
            scopeId: "ulvia-provider-control",
            collection: control.collection("ulvia_provider_secrets"),
            secretCrypto: controlCrypto,
        }),
    ).read(instance.id);
    if (!credentials) {
        throw new Error("Existing instance key required");
    }
    const db = mongo.db(instanceDatabaseName(instance.storageKey));
    if (!(await db.collection("system_keys").findOne({ _id: "field_index" as never }))) {
        throw new Error("Existing field encryption state required");
    }
    const crypto = await createFieldCrypto(
        "default",
        await createEnvelopeSecretCrypto(db, {
            activeKeyId: "instance",
            keysHex: { instance: credentials.kekHex },
            rotateOnStart: false,
        }),
        db,
    );
    const records = new PrivateRecords<WorkspacePoolState>(
        db,
        "sandbox_workspace_pools",
        instance.id,
        crypto,
        4 * 1024 ** 2,
    );
    await records.init();
    const previous = await records.get(instance.id, "allocation");
    if ((previous?.revision ?? null) !== input.expectedRevision) {
        throw new Error("Workspace allocation revision conflict");
    }
    const next = parseWorkspacePool({
        format: "workspace-pool/v1",
        revision: (previous?.revision ?? 0) + 1,
        enabled: input.enabled,
        maximumWorkspaces: input.maximumWorkspaces,
        maximumActive: input.maximumActive,
        entries: previous ? parseWorkspacePool(previous).entries : [],
    });
    if (
        next.entries.filter((e) => e.view?.state !== "deleted").length > next.maximumWorkspaces ||
        next.entries.filter((e) => e.compute).length > next.maximumActive
    ) {
        throw new Error("Stop/delete resources before lowering allocation below retained consumption");
    }
    const saved = previous
        ? await records.replace(instance.id, "allocation", next.revision, previous.revision, next)
        : await records.insert(instance.id, "allocation", next.revision, next);
    if (!saved) {
        throw new Error("Concurrent workspace allocation change");
    }
    process.stdout.write(
        JSON.stringify({
            instanceId: instance.id,
            revision: next.revision,
            enabled: next.enabled,
            maximumWorkspaces: next.maximumWorkspaces,
            maximumActive: next.maximumActive,
        }) + "\n",
    );
} finally {
    await mongo.close();
}

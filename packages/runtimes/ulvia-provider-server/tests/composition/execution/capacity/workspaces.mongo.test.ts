import { expect, test } from "bun:test";
import { MongoClient } from "mongodb";
import { randomBytes } from "node:crypto";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { createEnvelopeSecretCrypto } from "../../../../src/runtime/stores/envelopeCrypto";
import { workspacePoolStore } from "../../../../src/runtime/instances/composition/execution/accounting/workspaces/store";
const native = process.env.ULVIA_DIAGNOSTICS_TEST_MONGO ? test : test.skip;

native("encrypted deleted identities survive restarts, reject active reservations and isolate instances", async () => {
    const mongo = new MongoClient(process.env.ULVIA_DIAGNOSTICS_TEST_MONGO!);
    await mongo.connect();
    const db = mongo.db("retired_" + crypto.randomUUID().replaceAll("-", ""));
    try {
        const fields = await createFieldCrypto(
            "default",
            await createEnvelopeSecretCrypto(db, {
                activeKeyId: "instance",
                keysHex: { instance: randomBytes(32).toString("hex") },
                rotateOnStart: false,
            }),
            db,
        );
        const open = async (scope: string) => (await workspacePoolStore(db, fields, scope)).retired!;
        const store = await open("instance");
        const id = crypto.randomUUID(),
            imageDigest = "sha256:" + "a".repeat(64);
        const entry = {
            id,
            owner: "private-owner",
            nodeId: "node",
            imageDigest,
            compute: null,
            operation: null,
            resources: { cpus: 1, guestMemoryMiB: 256, hostMemoryMiB: 384, diskBytes: 67108864 },
            view: {
                state: "deleted" as const,
                id,
                imageDigest,
                createdAt: 1,
                revision: 6,
                incarnation: 1,
                lastActivityAt: 1,
                expiresAt: 0,
                failure: null,
                savedGeneration: 0,
                snapshotBytes: 0,
            },
        };
        await expect(store.put({ ...entry, compute: crypto.randomUUID() })).rejects.toThrow("Invalid retired");
        expect(await store.get(id)).toBeNull();
        await store.put(entry);
        await store.put(entry);
        await expect(store.put({ ...entry, owner: "other" })).rejects.toThrow("identity conflict");
        expect(await (await open("foreign")).get(id)).toBeNull();
        expect(await (await open("instance")).get(id)).toEqual(entry);
        const rows = await db.collection("sandbox_retired_workspaces").find({}).toArray();
        expect(rows).toHaveLength(1);
        expect(JSON.stringify(rows)).not.toContain(entry.owner);
    } finally {
        await db.dropDatabase();
        await mongo.close();
    }
});

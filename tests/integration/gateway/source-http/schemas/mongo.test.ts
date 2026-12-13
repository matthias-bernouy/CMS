import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { MongoSourceSchemaVersions } from "@bernouy/cms-gateway/source/schema/mongo";
import { MongoSchemaVersions } from "@bernouy/cms-gateway/provider/schema-mongo";
import { nativeSchemaJourney } from "./journey";
import { contentMongo } from "../../../content/mongo";
import { descriptor, schemaSeal, sealScope } from "./fixture";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Source Mongo schema versions", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("actual native Gateway and SDK independently retain durable input-dependent schema seals", async () => {
        const gateway = mongo.client.db(`source_schema_gw_${crypto.randomUUID()}`);
        const receiver = mongo.client.db(`source_schema_sdk_${crypto.randomUUID()}`);
        try {
            await nativeSchemaJourney((scope) => ({
                gateway: { seal: (value) => new MongoSourceSchemaVersions(gateway, scope).seal(value) },
                receiver: { seal: (value) => new MongoSourceSchemaVersions(receiver, scope).seal(value) },
            }));
            expect(await gateway.collection("schema_versions").countDocuments()).toBe(1);
            expect(await receiver.collection("schema_versions").countDocuments()).toBe(1);
        } finally {
            await gateway.dropDatabase();
            await receiver.dropDatabase();
        }
    });

    test("native seals preserve exact v1 identities across code/approval/credential changes and adapter reopening", async () => {
        const db = mongo.client.db(`source_schema_${crypto.randomUUID()}`);
        try {
            const value = schemaSeal();
            await new MongoSchemaVersions(db).seal(
                {
                    instanceId: value.instanceId,
                    siteId: value.siteId,
                    providerId: value.target.authorityId,
                    installationId: value.target.installationId,
                    contractId: value.target.owner.sourceId,
                    resolverId: value.target.capabilityId,
                },
                value.descriptor,
            );
            const previous = await db.collection("schema_versions").findOne({});
            expect(previous?._id).toBe("a9d36d1bc1b5d4d44551ae7daa9d6c2afb4d2a6f84a3de9df1e8bcc104d9cf0a");
            const store = new MongoSourceSchemaVersions(db, sealScope);
            await store.seal(value);
            await expect(store.seal({ ...value, descriptor: descriptor(true) })).rejects.toHaveProperty(
                "code",
                "SCHEMA_VERSION_CONFLICT",
            );
            const changed = {
                ...value,
                actor: { kind: "user" as const, subjectId: "another-user", authorizationRevision: 7 },
                target: {
                    ...value.target,
                    source: { ...value.target.source, version: "2.0.0" },
                    requested: { ...value.target.requested, version: "2.0.0" },
                    owner: { ...value.target.owner, version: "2.0.0" },
                    runtimeInstanceId: "runtime:replacement",
                    authorityDigest: `sha256:${"c".repeat(64)}`,
                },
            };
            await new MongoSourceSchemaVersions(db, sealScope).seal(changed);
            await expect(store.seal({ ...changed, descriptor: descriptor(true) })).rejects.toHaveProperty(
                "code",
                "SCHEMA_VERSION_CONFLICT",
            );
            expect(await db.collection("schema_versions").findOne({})).toEqual(previous);
            expect(await db.collection("schema_versions").countDocuments()).toBe(1);
        } finally {
            await db.dropDatabase();
        }
    });

    test("concurrent native resolver replies admit exactly one digest per resource/version", async () => {
        const db = mongo.client.db(`source_schema_${crypto.randomUUID()}`);
        try {
            const value = schemaSeal();
            const store = new MongoSourceSchemaVersions(db, sealScope);
            const outcomes = await Promise.allSettled(
                Array.from({ length: 32 }, (_, index) =>
                    store.seal({ ...value, descriptor: descriptor(index % 2 === 0) }),
                ),
            );
            expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(16);
            const refused = outcomes.filter(({ status }) => status === "rejected");
            expect(refused).toHaveLength(16);
            expect(
                refused.every(
                    (result) => result.status === "rejected" && result.reason.code === "SCHEMA_VERSION_CONFLICT",
                ),
            ).toBe(true);
            expect(await db.collection("schema_versions").countDocuments()).toBe(1);
        } finally {
            await db.dropDatabase();
        }
    });
});

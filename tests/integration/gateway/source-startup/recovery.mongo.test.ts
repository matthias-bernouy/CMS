import { nativeSourceReaders } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/stores";
import { expect, test, spyOn } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { hostingRuntimeFixture } from "../../../../packages/runtimes/ulvia-provider-server/tests/hosting/runtime-fixture";
import type { SourceCredentialState } from "@bernouy/cms-gateway/source/credentials";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "an interrupted fresh transition resumes without replacing any committed Source keys",
    async () => {
        const mongo = await contentMongo();
        try {
            const f = await hostingRuntimeFixture(mongo.url);
            try {
                const committed: SourceCredentialState[] = [];
                const create = f.sourceCredentials.create.bind(f.sourceCredentials);
                const fail = spyOn(f.sourceCredentials, "create").mockImplementation(async (input) => {
                    const key = await create(input);
                    committed.push(key);
                    if (committed.length === 5) {
                        throw new Error("interrupted after forward key");
                    }
                    return key;
                });
                try {
                    await expect(f.hosting.initialize()).rejects.toThrow("interrupted after forward key");
                } finally {
                    fail.mockRestore();
                }
                expect(committed).toHaveLength(5);
                const failed = await f.instances.get(committed[0]!.identity.instanceId);
                expect(failed?.status).toBe("failed");
                const db = f.client.db(instanceDatabaseName(failed!.storageKey));
                expect(await db.collection("cms_source_selections").countDocuments()).toBe(0);
                const { instance } = await f.hosting.initialize();
                expect(instance.status).toBe("ready");
                expect(instance.id).toBe(failed!.id);
                for (const key of committed) {
                    expect(await f.sourceCredentials.state(key.identity)).toEqual(key);
                }
                const readers = nativeSourceReaders(db, { instanceId: instance.id, siteId: "default" }, () =>
                    new Date().toISOString(),
                );
                const state = await readers.selections.get({ instanceId: instance.id, siteId: "default" });
                expect(state?.revision).toBe(1);
                expect(state!.selections.length).toBeGreaterThan(10);
            } finally {
                await f.close();
            }
        } finally {
            await mongo.close();
        }
    },
    180_000,
);

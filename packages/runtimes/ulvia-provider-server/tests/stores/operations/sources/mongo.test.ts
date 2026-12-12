import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { contentMongo } from "../../../../../../../tests/integration/content/mongo";
import { MongoProviderOperationStore } from "../../../../src/runtime/provider-operations/MongoProviderOperationStore";
import { nativeOperationFixture } from "./fixture";
import type { ProviderOperationRecord } from "@bernouy/ulvia-provider";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "native durable Source operations in Mongo",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);

        test("a persisted native queue survives adapter/worker reconstruction and an expired wire lease, then replays without another effect", async () => {
            const db = mongo.client.db(`source_operations_${crypto.randomUUID()}`);
            const store = new MongoProviderOperationStore(db);
            await store.init();
            const f = await nativeOperationFixture(store);
            let host = await f.mount();
            try {
                const expiresAt = f.claims("notes.write").expiresAt * 1000;
                const response = await host.call({ delegation: { ticket: "a".repeat(43), expiresAt } });
                expect(response.status).toBe(202);
                const { operationId } = await response.json();
                const saved = await db
                    .collection<Omit<ProviderOperationRecord, "id"> & { _id: string }>("ulvia_provider_operations")
                    .findOne({ _id: operationId });
                expect(saved?.status).toBe("queued");
                expect(saved?.context.sourceInvocation.protocol).toBe("ulvia-source-invocation/v1");
                expect(JSON.stringify(saved)).not.toContain("a".repeat(43));
                expect(JSON.stringify(saved)).not.toContain("Bearer ");
                await host.executor.stop();
                f.setClock(Math.floor(expiresAt / 1000) + 600);
                f.control.held = false;
                // Recreate the queue adapter against the same physical collection, not a copied memory record.
                const restored = new MongoProviderOperationStore(db);
                await restored.init();
                const second = await f.mount(restored);
                host = second;
                expect(await second.executor.recover()).toBe(1);
                expect(f.control.effects).toBe(1);
                expect((await restored.get(f.options.scope.siteId, operationId))?.result).toBe(true);
                expect(await (await second.call()).json()).toEqual({ operationId });
                expect(f.control.effects).toBe(1);
                expect(await restored.get("foreign-site", operationId)).toBeNull();
                f.control.allowed = false;
                expect((await second.call()).status).toBe(403);
                expect((await restored.get(f.options.scope.siteId, operationId))?.status).toBe("succeeded");
            } finally {
                await host.executor.stop();
                await db.dropDatabase();
            }
        });
    },
);

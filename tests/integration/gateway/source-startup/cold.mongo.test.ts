import { expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { ProviderExecutionSupport } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/execution/validation/support";
import { managedReleaseReader } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/retention";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;

integration(
    "retention and cold opening refuse missing native selections and run without predecessor state",
    async () => {
        const mongo = await contentMongo();
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            try {
                const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
                const reader = managedReleaseReader(
                    f.client,
                    new ProviderExecutionSupport(),
                    f.env.ULVIA_PROVIDER_PUBLIC_URL,
                );
                const journal = db.collection("cms_source_state_transitions");
                await journal.updateOne({ completed: true }, { $set: { completed: false } });
                await expect(reader.required(f.instance, false)).rejects.toThrow("Unfinished native Source transition");
                await expect(f.maintenancePlan()).rejects.toThrow("Unfinished native Source transition");
                await journal.updateOne({ completed: false }, { $set: { completed: true } });
                const selections = db.collection("cms_source_selections");
                const head = await selections.findOne({});
                expect(head).toBeTruthy();
                await selections.deleteOne({ _id: head!._id });
                await expect(reader.required(f.instance, false)).rejects.toThrow("explicit migration required");
                await expect(f.nativeHost().sourceGateway(f.instance)).rejects.toThrow("explicit migration required");
                await expect(f.maintenancePlan()).rejects.toThrow("SYSTEM_SOURCE_STATE_INCOMPLETE");
                expect(await selections.countDocuments()).toBe(0);
                await selections.insertOne(head!);
                const retired = [
                    "cms_contract_selections",
                    "cms_provider_installations",
                    "cms_manifest_heads",
                    "cms_manifest_artifacts",
                ];
                for (const name of retired) {
                    expect((await db.collection(name).deleteMany({})).deletedCount).toBeGreaterThan(0);
                }
                await f.reopen();
                expect((await f.maintenancePlan()).migrations).toEqual([]);
                const inventory = await reader.required(f.instance, false);
                expect(inventory.some((pin) => pin.contractId === "ulvia/cms.installations")).toBeTrue();
                expect(inventory.some((pin) => pin.contractId === "ulvia/provider.connections")).toBeFalse();
                const lease = await f.nativeHost().sourceGateway(f.instance);
                try {
                    expect(
                        await lease.resource.invoker.invoke({
                            ...lease.resource.scope,
                            sourceId: "ulvia/cms.installations",
                            capabilityId: "initialization.entry",
                            actor: { kind: "anonymous" },
                            input: {},
                        }),
                    ).toMatchObject({ kind: "success", output: { pending: true } });
                } finally {
                    lease.release();
                }
                for (const name of retired) {
                    expect(await db.collection(name).countDocuments()).toBe(0);
                }
            } finally {
                await f.close();
            }
        } finally {
            await mongo.close();
        }
    },
    180_000,
);

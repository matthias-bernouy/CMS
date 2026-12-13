import { expect } from "bun:test";
import type { OfficialSourceClusterOptions } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/cluster/interfaces";
import { officialSourceClusterPlan } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/cluster/plan";
import { MongoOfficialSourceClusterRegistry } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/cluster/registry";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";

export async function assertClusterBoundaries(options: OfficialSourceClusterOptions, instanceId: string) {
    const rows = options.mongo.db().collection("ulvia_provider_instances");
    const record = (await rows.findOne({ id: instanceId }))!;
    await rows.updateOne({ _id: record._id }, { $set: { unrelatedNoise: "x".repeat(8 * 1024 * 1024) } });
    let bytes = 0;
    const succeeded = (event: { commandName: string; reply: { cursor?: { firstBatch?: unknown[] } } }) => {
        if (event.commandName === "aggregate") {
            bytes = Math.max(bytes, Buffer.byteLength(JSON.stringify(event.reply.cursor?.firstBatch ?? [])));
        }
    };
    options.mongo.on("commandSucceeded", succeeded);
    try {
        const registry = new MongoOfficialSourceClusterRegistry(options.mongo.db());
        const found = [];
        for await (const instance of registry.scan()) {
            found.push(instance.id);
        }
        expect(found).toHaveLength(5);
        expect(found).toContain(instanceId);
        expect(bytes).toBeLessThan(128 * 1024);
    } finally {
        options.mongo.off("commandSucceeded", succeeded);
        await rows.updateOne({ _id: record._id }, { $unset: { unrelatedNoise: "" } });
    }
    await rows.updateOne({ _id: record._id }, { $set: { label: "x".repeat(2 * 1024 * 1024) } });
    try {
        await expect(officialSourceClusterPlan(options)).rejects.toThrow("REGISTRY_BOUND");
        expect(await options.mongo.db().collection("cms_source_credentials").countDocuments()).toBe(0);
    } finally {
        await rows.updateOne({ _id: record._id }, { $set: { label: record.label } });
    }
    const transitions = options.mongo.db().collection("ulvia_provider_instance_transitions");
    const active = await transitions.insertOne({ status: "running" });
    try {
        await expect(officialSourceClusterPlan(options)).rejects.toThrow("ACTIVE_TRANSITION");
        expect(await options.mongo.db().collection("cms_source_credentials").countDocuments()).toBe(0);
    } finally {
        await transitions.deleteOne({ _id: active.insertedId });
    }
    const installed = options.mongo
        .db(instanceDatabaseName(record.storageKey))
        .collection<{ _id: string; siteId: string }>("cms_provider_installations");
    const unknown = Array.from({ length: 130 }, (_, index) => ({
        _id: `unreviewed-external-${index}`,
        siteId: "default",
    }));
    await installed.insertMany(unknown);
    try {
        await expect(officialSourceClusterPlan(options)).rejects.toThrow("EXTERNAL_OR_INCOMPLETE_INSTALLATIONS");
        expect(await options.mongo.db().collection("cms_source_credentials").countDocuments()).toBe(0);
    } finally {
        await installed.deleteMany({ _id: { $in: unknown.map((row) => row._id) } });
    }
}

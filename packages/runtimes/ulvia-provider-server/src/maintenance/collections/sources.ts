import { createHash } from "node:crypto";
import { join } from "node:path";
import type { MongoClient } from "mongodb";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { convertedRepositorySourceSnapshots } from "@bernouy/repository/repository/sources";
import { MongoProviderInstanceRegistry } from "../../runtime/instances/MongoProviderInstanceRegistry";
import { instanceDatabaseName } from "../../runtime/stores/storageRoots";
import { migrationStores, sourceExecutionStores, nativeMaintenanceReaders } from "../forms/stores";

/** Only explicitly selected Registry instances own Repository source archives. */
async function* conversions(mongo: MongoClient, filesDirectory: string) {
    for await (const instance of new MongoProviderInstanceRegistry(mongo.db()).scan()) {
        const db = mongo.db(instanceDatabaseName(instance.storageKey));
        if (instance.systemPlan?.format === "ulvia-source/v1" && (await nativeMaintenanceReaders(db, instance.id))) {
            continue;
        }
        const stores =
            instance.systemPlan?.format === "ulvia-source/v1" ? sourceExecutionStores(db) : migrationStores(db);
        const selected = await stores.selections.get("default");
        if (!selected?.plan.selections.some(({ contractId }) => contractId === "ulvia/repository")) {
            continue;
        }
        if (!["ready", "disabled"].includes(instance.status)) {
            throw new Error("COLLECTIONS_MIGRATION_INSTANCE_NOT_READY");
        }
        for await (const row of convertedRepositorySourceSnapshots(
            join(filesDirectory, instance.storageKey, "repository"),
        )) {
            yield { instanceId: instance.id, ...row };
        }
    }
}
export async function collectionSourceMigrationPlan(mongo: MongoClient, filesDirectory?: string) {
    const hash = createHash("sha256");
    const instances = new Set<string>();
    let sources = 0,
        refused = 0;
    if (filesDirectory) {
        for await (const row of conversions(mongo, filesDirectory)) {
            instances.add(row.instanceId);
            sources++;
            if (!row.conversion.valid) {
                refused++;
            }
            hash.update(canonicalizeIJson(row, 64));
        }
    }
    return { digest: hash.digest("hex"), instances: [...instances].sort(), sources, refused };
}
export async function exportCollectionSourceMigration(
    mongo: MongoClient,
    filesDirectory: string | undefined,
    expected: string,
    write: (row: unknown) => Promise<void>,
) {
    const before = await collectionSourceMigrationPlan(mongo, filesDirectory);
    if (before.digest !== expected) {
        throw new Error("COLLECTIONS_MIGRATION_PLAN_CHANGED");
    }
    await write({ schema: "ulvia.collection-source-conversion/v1", ...before });
    const hash = createHash("sha256");
    if (filesDirectory) {
        for await (const row of conversions(mongo, filesDirectory)) {
            hash.update(canonicalizeIJson(row, 64));
            await write(row);
        }
    }
    if (hash.digest("hex") !== expected) {
        throw new Error("COLLECTIONS_MIGRATION_PLAN_CHANGED");
    }
}

import type { OfficialSourceClusterOptions } from "./interfaces";
import type { OfficialSourceStateSnapshot } from "../interfaces";
import { MongoSourceInstanceReader } from "../../../../runtime/authentication/sources/registry";
import { instanceDatabaseName } from "../../../../runtime/stores/storageRoots";
import { MongoSiteUpgradeStorage } from "@bernouy/repository/upgrades/mongo";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { sourceExecutionStores } from "../../../forms/stores";
import { proposeOfficialSourceState } from "../proposal";

/** Known official default-site transition only. Registry cursors close on every refusal or early exit. */
export async function* scanOfficialSourceCluster(options: OfficialSourceClusterOptions) {
    await options.assertMaintenance();
    const registry = new MongoSourceInstanceReader(options.mongo.db());
    if (
        await options.mongo
            .db()
            .collection("ulvia_provider_instance_transitions")
            .findOne({ status: { $ne: "succeeded" } }, { projection: { _id: 1 } })
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_ACTIVE_TRANSITION");
    }
    let count = 0;
    for await (const instance of registry.scan()) {
        if (
            ++count > 4096 ||
            !["ready", "disabled"].includes(instance.status) ||
            instance.systemPlan?.format !== "ulvia-source/v1"
        ) {
            throw new Error("SYSTEM_SOURCE_STATE_CLUSTER_UNREVIEWED");
        }
        const db = options.mongo.db(instanceDatabaseName(instance.storageKey));
        const readSnapshot = async (): Promise<OfficialSourceStateSnapshot> => {
            await options.assertMaintenance();
            if (canonicalizeIJson(await registry.get(instance.id)) !== canonicalizeIJson(instance)) {
                throw new Error("SYSTEM_SOURCE_STATE_INSTANCE_CHANGED");
            }
            if (await new MongoSiteUpgradeStorage(db).getActive("default")) {
                throw new Error("SYSTEM_SOURCE_STATE_SITE_TRANSITION");
            }
            const stores = sourceExecutionStores(db);
            const headers = await db
                .collection<{ _id: string; siteId: string }>("cms_provider_installations")
                .find({ siteId: "default" }, { projection: { _id: 1 } })
                .sort({ _id: 1 })
                .limit(2)
                .toArray();
            if (headers.length !== 1) {
                throw new Error("SYSTEM_SOURCE_STATE_EXTERNAL_OR_INCOMPLETE_INSTALLATIONS");
            }
            const installed = await stores.installations.get({ siteId: "default", installationId: headers[0]!._id });
            const selected = await stores.selections.get("default");
            if (!installed || !selected) {
                throw new Error("SYSTEM_SOURCE_STATE_EXTERNAL_OR_INCOMPLETE_INSTALLATIONS");
            }
            return {
                scope: { instanceId: instance.id, siteId: "default" },
                plan: instance.systemPlan!,
                installation: installed,
                selected,
            };
        };
        const proposal = await proposeOfficialSourceState(
            await readSnapshot(),
            options.artifacts,
            options.endpoint,
            options.clock(),
        );
        yield { instance, db, proposal, readSnapshot };
    }
}

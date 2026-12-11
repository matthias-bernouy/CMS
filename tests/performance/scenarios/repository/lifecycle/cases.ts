import { collectionPublicationFixture } from "../publication/collection-fixture";
import { registryCalls, registryClient } from "../client";
import { assertCondition, requireRecord } from "../../queries/types";
import type { CapabilityInventory, Variant } from "../../../capabilities/types";
import type { QueryEnvironment } from "../../queries/execute";
import type { PreparedSample } from "../../../harness/execution/samples";

export const COLLECTION_LIFECYCLE = [
    "archive-collection",
    "archive-collection-version",
    "restore-collection",
    "restore-collection-version",
];
export async function prepareCollectionLifecycle(
    inventory: CapabilityInventory,
    environment: QueryEnvironment,
    capability: string,
    binding: string,
    variant: Variant,
): Promise<PreparedSample> {
    const state = await collectionPublicationFixture(inventory, environment, capability);
    const query = {
        publisherId: state.resource.namespace,
        collectionId: state.resource.id,
        namespaceRevision: state.source.namespaceRevision,
        limit: 1,
    };
    const reading = capability === "get-collection-archive-state";
    const restoring = capability.startsWith("restore-");
    const versioned = capability.endsWith("-version");
    const target = { ...query, ...(versioned ? { version: state.resource.version } : {}) };
    const { limit: _limit, ...mutationTarget } = target;
    let before = await state.fixture("get-collection-archive-state", query);
    if (restoring || (reading && variant === "invalidation")) {
        const archive = versioned ? "archive-collection-version" : "archive-collection";
        await state.checked(archive, {
            ...mutationTarget,
            expectedRevision: before.revision,
            reason: "Performance fixture",
        });
        before = await state.fixture("get-collection-archive-state", query);
    }
    const input = reading
        ? query
        : {
              ...mutationTarget,
              expectedRevision: before.revision,
              ...(restoring ? {} : { reason: "Performance fixture" }),
          };
    const expected = reading ? (variant === "invalidation" ? "archived" : "active") : restoring ? "active" : "archived";
    const assertState = (output: unknown) => {
        const row = requireRecord(output);
        assertCondition(row.versionCount === 1 && Array.isArray(row.versions) && row.versions.length === 1);
        const version = requireRecord(row.versions[0]);
        assertCondition(version.version === state.resource.version && version.status === expected);
        assertCondition(row.revision === Number(before.revision) + (reading ? 0 : 1));
        if (expected === "archived") {
            assertCondition(typeof version.purgeAfter === "string" && Date.parse(version.purgeAfter) > Date.now());
        }
    };
    return {
        async send() {
            return (await state.call(capability, binding, input, assertState)).observation;
        },
        async verify() {
            const saved = await state.fixture("get-collection-archive-state", query);
            assertState(saved);
            const foreign = registryCalls(registryClient(inventory, environment));
            const denied = await foreign.call(capability, "http", input);
            assertCondition(!denied.observation.validated && denied.observation.status === 409);
            const stale = await state.call(capability, "http", reading ? { ...query, cursor: "invalid" } : input);
            assertCondition(!stale.observation.validated && stale.observation.status === 409);
            assertCondition(
                JSON.stringify(await state.fixture("get-collection-archive-state", query)) === JSON.stringify(saved),
            );
            const catalogue = await state.fixture("catalogue-list", {
                kind: "collection",
                publisherId: query.publisherId,
                id: query.collectionId,
                version: state.resource.version,
                limit: 1,
            });
            assertCondition(
                Array.isArray(catalogue.releases) && catalogue.releases.length === (expected === "archived" ? 0 : 1),
            );
            const downloaded = await state.checked("release-download", state.coordinate);
            assertCondition(
                downloaded instanceof Uint8Array && Buffer.from(downloaded).toString() === state.resource.canonicalJson,
            );
        },
        async close() {
            await state.checked("publication-abort", state.uploadScope);
        },
    };
}

import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { collectionTarget } from "../resources";
import { assertCondition, requireRecord } from "../../queries/types";
import type { PreparedSample } from "../../../harness/execution/samples";
import type { settingsTenants } from "../../content/settings/tenant";
import type { QueryEnvironment } from "../../queries/execute";
import type { publicationCollection } from "../../repository/resources/collection";

const CONTRACT = "ulvia/cms.installations";
export async function prepareCollectionRemoval(
    lease: Awaited<ReturnType<ReturnType<typeof settingsTenants>>>,
    environment: QueryEnvironment,
    resource: Awaited<ReturnType<typeof publicationCollection>>,
    binding: string,
): Promise<PreparedSample> {
    const state = lease.value;
    try {
        await state.prepare(binding);
        const read = () => state.fixture("list-collection-installations", {}, CONTRACT);
        const target = await collectionTarget(state, resource);
        await state.fixture(
            "install-collection",
            { expectedRevision: (await read()).revision, targets: [target] },
            CONTRACT,
        );
        const before = await read();
        const input = { collectionId: resource.id, expectedRevision: before.revision };
        return {
            async send() {
                return (
                    await state.client(CONTRACT, "uninstall-collection", binding, input, (output) => {
                        const row = requireRecord(output);
                        assertCondition(row.status === "completed" && row.revision === Number(before.revision) + 1);
                    })
                ).observation;
            },
            async verify() {
                const after = await read();
                assertCondition(Array.isArray(after.items) && Array.isArray(before.items));
                assertCondition(
                    canonicalizeIJson(after.items) ===
                        canonicalizeIJson(
                            before.items.filter((item) => requireRecord(item).collectionId !== resource.id),
                        ),
                );
                const replay = await state.fixture("uninstall-collection", input, CONTRACT);
                assertCondition(replay.status === "completed" && replay.revision === after.revision);
                const foreign = await state.client(CONTRACT, "uninstall-collection", "http", input, undefined, {
                    httpCredentials: { cookie: environment.main.cookie },
                });
                assertCondition(!foreign.observation.validated && [401, 403].includes(foreign.observation.status));
                assertCondition(canonicalizeIJson(await read()) === canonicalizeIJson(after));
                const release = await state.fixture("get-collection-release", target, CONTRACT);
                assertCondition(release.digest === resource.digest);
            },
            async close() {
                lease.release();
            },
        };
    } catch (error) {
        lease.release();
        throw error;
    }
}

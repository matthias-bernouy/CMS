import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { requiredVariants } from "../../capabilities/policies";
import { lifecycleScenarios } from "../lifecycle";
import { assertCondition, requireRecord } from "../queries/types";
import type { settingsTenants } from "../content/settings/tenant";
import type { CapabilityInventory, Obligation } from "../../capabilities/types";
import type { PreparedSample } from "../../harness/execution/samples";

const contract = "ulvia/cms.installations";
const sourceId = "ulvia/cms.forms";
const list = "sources.installations.list";
const get = "sources.installations.get";
const status = "sources.installations.set-status";
const selections = "sources.selections.get";
const replace = "sources.selections.replace";

export function sourceScenarios(
    inventory: CapabilityInventory,
    fixture: string,
    lease: ReturnType<typeof settingsTenants>,
) {
    return [list, get, status, selections, replace].flatMap((id) => {
        const target = inventory.targets.find(
            (row) => !row.retained && row.release.contractId === contract && row.definition.id === id,
        );
        assertCondition(target, "source-inventory-stale");
        return lifecycleScenarios(
            inventory,
            fixture,
            "installation-sources",
            contract,
            [id],
            async (environment, capability, obligation) => prepare(await lease(environment), capability, obligation),
            requiredVariants(target),
        );
    });
}

async function prepare(
    lease: Awaited<ReturnType<ReturnType<typeof settingsTenants>>>,
    capability: string,
    obligation: Obligation,
): Promise<PreparedSample> {
    const { fixture, client } = lease.value;
    const call = (name: string, input: Record<string, unknown> = {}) => fixture(name, input, contract);
    let restore = async () => {};
    const close = async () => {
        try {
            await restore();
        } finally {
            lease.release();
        }
    };
    try {
        await lease.value.prepare(obligation.binding);
        const page = await call(list, { sourceId, limit: 2 });
        assertCondition(Array.isArray(page.items) && page.items.length === 1);
        const item = requireRecord(page.items[0]);
        const reference = { sourceId, installationId: item.installationId };
        const read = async () => requireRecord((await call(get, reference)).installation);
        const state = await call(selections);
        assertCondition(
            item.status === "enabled" &&
                Array.isArray(state.selections) &&
                !state.selections.some((pin) => pin.sourceId === sourceId),
        );
        const change = async (value: string) => {
            const before = await read();
            await call(status, { ...reference, status: value, expectedRevision: before.revision });
        };
        restore = async () => {
            if ((await read()).status === "disabled") {
                await change("enabled");
            }
        };
        const selectionInput = (row: Readonly<Record<string, unknown>>) => ({
            expectedRevision: row.revision,
            selections: row.selections,
            grants: row.grants,
        });
        const rounds = obligation.variant === "history" ? 12 : obligation.variant === "invalidation" ? 1 : 0;
        for (let i = 0; i < rounds; i++) {
            if (capability === selections || capability === replace) {
                await call(replace, selectionInput(await call(selections)));
            } else {
                await change("disabled");
                await change("enabled");
            }
        }
        let expectedRevision = 0;
        return {
            async send() {
                const current = await call(selections);
                const row = await read();
                const large = obligation.variant === "large";
                const input =
                    capability === list
                        ? large
                            ? { limit: 100 }
                            : { sourceId, limit: 1 }
                        : capability === get
                          ? reference
                          : capability === status
                            ? { ...reference, status: "disabled", expectedRevision: row.revision }
                            : capability === replace
                              ? selectionInput(current)
                              : {};
                expectedRevision = Number(capability === replace ? current.revision : row.revision) + 1;
                return (
                    await client(contract, capability, obligation.binding, input, (output) => {
                        const result = requireRecord(output);
                        if (capability === list) {
                            assertCondition(
                                Array.isArray(result.items) &&
                                    result.items.length >= (large ? 10 : 1) &&
                                    result.items.some((entry) => entry.installationId === item.installationId),
                            );
                        } else if (capability === get || capability === status) {
                            const saved = capability === get ? requireRecord(result.installation) : result;
                            assertCondition(
                                saved.installationId === item.installationId &&
                                    saved.digest === item.digest &&
                                    saved.status === (capability === status ? "disabled" : "enabled") &&
                                    saved.revision === (capability === status ? expectedRevision : row.revision),
                            );
                        } else {
                            assertCondition(
                                result.revision === (capability === replace ? expectedRevision : current.revision) &&
                                    canonicalizeIJson(result.selections) === canonicalizeIJson(state.selections) &&
                                    canonicalizeIJson(result.grants) === canonicalizeIJson(state.grants),
                            );
                        }
                    })
                ).observation;
            },
            async verify() {
                if (capability === status) {
                    assertCondition((await read()).status === "disabled");
                }
                if (capability === replace) {
                    assertCondition((await call(selections)).revision === expectedRevision);
                }
            },
            close,
        };
    } catch (error) {
        await close();
        throw error;
    }
}

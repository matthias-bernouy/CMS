import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { assertCondition, requireRecord } from "../../queries/types";
import type { PreparedSample } from "../../../harness/execution/samples";
import type { settingsTenants } from "../../content/settings/tenant";
import type { QueryEnvironment } from "../../queries/execute";
const CONTRACT = "ulvia/cms.installations";

export async function prepareContractRemoval(
    lease: Awaited<ReturnType<ReturnType<typeof settingsTenants>>>,
    environment: QueryEnvironment,
    binding: string,
): Promise<PreparedSample> {
    const state = lease.value;
    const read = () => state.fixture("list-provider-installations", {}, CONTRACT);
    let target: Readonly<Record<string, unknown>> | undefined;
    const close = async () => {
        try {
            if (target) {
                const current = await read();
                if (
                    Array.isArray(current.selections) &&
                    !current.selections.some((item) => requireRecord(item).contractId === target!.contractId)
                ) {
                    const { siteId: _siteId, ...pin } = target;
                    await state.fixture("select-contract", pin, CONTRACT);
                }
            }
        } finally {
            lease.release();
        }
    };
    try {
        await state.prepare(binding);
        const before = await read();
        assertCondition(Array.isArray(before.selections));
        target = before.selections.map(requireRecord).find(({ contractId }) => contractId === "ulvia/cms.authoring");
        assertCondition(target);
        const input = { contractId: target.contractId, expectedRevision: before.selectionRevision };
        return {
            async send() {
                return (
                    await state.client(CONTRACT, "uninstall-contract", binding, input, (output) => {
                        const row = requireRecord(output);
                        assertCondition(
                            row.status === "completed" && row.revision === Number(before.selectionRevision) + 1,
                        );
                    })
                ).observation;
            },
            async verify() {
                const after = await read();
                assertCondition(
                    canonicalizeIJson(after.selections) ===
                        canonicalizeIJson(
                            (before.selections as readonly unknown[]).filter(
                                (item) => requireRecord(item).contractId !== target!.contractId,
                            ),
                        ),
                );
                const replay = await state.fixture("uninstall-contract", input, CONTRACT);
                assertCondition(replay.status === "completed" && replay.revision === after.selectionRevision);
                const foreign = await state.client(CONTRACT, "uninstall-contract", "http", input, undefined, {
                    httpCredentials: { cookie: environment.main.cookie },
                });
                assertCondition(!foreign.observation.validated && [401, 403].includes(foreign.observation.status));
                assertCondition(canonicalizeIJson(await read()) === canonicalizeIJson(after));
            },
            close,
        };
    } catch (error) {
        await close();
        throw error;
    }
}

import { initializeEmpty } from "../../../../integration/instance/repository/initializationClient";
import { scenarioClient } from "../../../harness/clients/session";
import { ClientFailure } from "../../../harness/clients/failure";
import { profileNewDatabases } from "../../../harness/docker/profiler";
import { assertCondition, requireRecord } from "../../queries/types";
import type { freshTenants } from "../../installations/fresh";
import type { CapabilityInventory } from "../../../capabilities/types";
import type { QueryEnvironment } from "../../queries/execute";

export async function exampleTenant(
    inventory: CapabilityInventory,
    environment: QueryEnvironment,
    binding: string,
    fresh: ReturnType<typeof freshTenants>,
) {
    const state = await fresh(environment, "http");
    try {
        await initializeEmpty(state.site.url, state.site.administrator, state.session.cookie);
        const session = state.session;
        const client = scenarioClient(inventory, session);
        const fixture = async (
            capability: string,
            input: Readonly<Record<string, unknown>> = {},
            contract = "ulvia/cms.installations",
        ) => {
            const result = await client(contract, capability, "http", input);
            if (!result.observation.validated) {
                throw new ClientFailure(`example-fixture-${capability}-${result.observation.failure ?? "invalid"}`);
            }
            return requireRecord(result.output);
        };
        await profileNewDatabases(environment.stack.id);
        return {
            session,
            client,
            fixture,
            prepare: () => assertCondition(binding === "http", "example-binding-withdrawn"),
            close: state.close,
        };
    } catch (error) {
        await state.close();
        throw error;
    }
}

export type ExampleTenant = Awaited<ReturnType<typeof exampleTenant>>;

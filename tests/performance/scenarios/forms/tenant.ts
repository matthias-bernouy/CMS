import { selectForms } from "../../../integration/instance/forms/selection";
import { scenarioClient } from "../../harness/clients/session";
import { assertCondition, requireRecord } from "../queries/types";
import type { CapabilityInventory } from "../../capabilities/types";
import type { FreshTenant } from "../installations/fresh";

export async function formsTenant(inventory: CapabilityInventory, fresh: FreshTenant, binding: string, select = true) {
    let candidate: Readonly<Record<string, unknown>> = {};
    if (select) {
        await selectForms(fresh.site.url, fresh.session.cookie);
    } else {
        // Only the retained select-contract measurement uses the predecessor selection shape.
        const { routes } = await fresh.fixture("list-provider-installations");
        assertCondition(Array.isArray(routes));
        const forms = routes.map(requireRecord).find((route) => route.contractId === "ulvia/cms.forms");
        assertCondition(forms && Array.isArray(forms.options));
        const ready = forms.options.map(requireRecord).find((option) => option.status === "ready");
        assertCondition(ready);
        candidate = requireRecord(ready.selection);
    }
    assertCondition(binding === "http", "forms-binding-withdrawn");
    const client = scenarioClient(inventory, fresh.session);
    const call = async (capability: string, input: Readonly<Record<string, unknown>>, contract = "ulvia/cms.forms") => {
        const result = await client(contract, capability, "http", input);
        assertCondition(result.observation.validated, `forms-fixture-${capability}-${result.observation.status}`);
        return requireRecord(result.output);
    };
    return { candidate, client, call, close: fresh.close };
}
export type FormsTenant = Awaited<ReturnType<typeof formsTenant>>;

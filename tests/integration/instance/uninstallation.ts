import { expect } from "bun:test";

type Call = (contract: string, capability: string, input?: Record<string, unknown>) => Promise<any>;
const INSTALLATIONS = "ulvia/cms.installations";

/** Real Edge/Provider/Mongo journey; restore resources before the following Content checks. */
export async function exerciseUninstallation(call: Call, target: Record<string, unknown>) {
    const before = await call(INSTALLATIONS, "list-collection-installations");
    const input = { collectionId: target.collectionId, expectedRevision: before.revision };
    const removed = await call(INSTALLATIONS, "uninstall-collection", input);
    expect(removed).toMatchObject({ status: "completed", revision: before.revision + 1 });
    expect(await call(INSTALLATIONS, "uninstall-collection", input)).toEqual(removed);
    const after = await call(INSTALLATIONS, "list-collection-installations");
    expect(after.items.some((item: { collectionId: string }) => item.collectionId === target.collectionId)).toBe(false);
    const restored = await call(INSTALLATIONS, "install-collection", {
        expectedRevision: after.revision,
        targets: [target],
    });
    expect(restored.items.some((item: { collectionId: string }) => item.collectionId === target.collectionId)).toBe(
        true,
    );

    const providers = await call(INSTALLATIONS, "list-provider-installations");
    const selected = providers.selections.find(
        (item: { contractId: string }) => item.contractId === "ulvia/cms.authoring",
    );
    expect(selected).toBeDefined();
    const contractInput = { contractId: selected.contractId, expectedRevision: providers.selectionRevision };
    const uninstalled = await call(INSTALLATIONS, "uninstall-contract", contractInput);
    expect(uninstalled).toMatchObject({ status: "completed", revision: providers.selectionRevision + 1 });
    expect(await call(INSTALLATIONS, "uninstall-contract", contractInput)).toEqual(uninstalled);
    const retained = await call(INSTALLATIONS, "list-provider-installations");
    expect(retained.selections.some((item: { contractId: string }) => item.contractId === selected.contractId)).toBe(
        false,
    );
    expect(retained.installations.map((item: { id: string }) => item.id)).toEqual(
        providers.installations.map((item: { id: string }) => item.id),
    );
    const { siteId: _siteId, ...pin } = selected;
    const reselected = await call(INSTALLATIONS, "select-contract", pin);
    expect(reselected.selected.some((item: { contractId: string }) => item.contractId === selected.contractId)).toBe(
        true,
    );
}

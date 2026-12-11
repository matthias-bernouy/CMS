import { expect, test } from "bun:test";
import { ContractUpgradeService } from "repository/providers/selections/core/upgrades/ContractUpgradeService";
import { InMemoryContractSelectionStore } from "repository/providers/selections/default-implementation/InMemoryContractSelectionStore";
import { MemorySiteUpgradeStorage } from "repository/site-upgrades/memory";
import type { CapabilityUsageEvidence } from "repository/providers/selections/interfaces/ContractUpgrade";
import { graphFixture, siteId } from "../fixtures";
import { executeCapability } from "@bernouy/ulvia-sdk/local";
import { installationsFeature } from "@bernouy/repository/features/installations";
import { context, services } from "../../installations/feature/fixture";

async function fixture(protectedContracts: string[] = []) {
    const graph = await graphFixture();
    const dependencies = {
        capture: async () => ({ ...graph.context, revision: "dependencies:1" }),
        isCurrent: async () => true,
    };
    const selections = new InMemoryContractSelectionStore(dependencies);
    await selections.replace(siteId, [await graph.select("ulvia/emailer"), await graph.select("ulvia/payment")], 0);
    let evidence: CapabilityUsageEvidence = { complete: true, revision: "usage:1", requirements: [], unknown: [] };
    const storage = new MemorySiteUpgradeStorage();
    const service = new ContractUpgradeService(selections, dependencies, storage, {
        protectedContracts,
        usage: async () => structuredClone(evidence),
        served: async () => ({ available: true, revision: "served:1" }),
    });
    return {
        ...graph,
        selections,
        storage,
        service,
        setEvidence: (value: CapabilityUsageEvidence) => {
            evidence = value;
        },
    };
}
test("contract API removes only one selection and safely repeats an uncertain response", async () => {
    const f = await fixture();
    const input = { contractId: "ulvia/emailer", expectedRevision: 1 };
    const call = () =>
        executeCapability(installationsFeature, "uninstall-contract", {
            input,
            context: { ...context, siteId, subjectId: "admin" },
            services: services({ gateway: { contractUpgrades: f.service } }),
        });
    expect(await call()).toMatchObject({ status: "completed", revision: 2 });
    expect(await call()).toMatchObject({ status: "completed", revision: 2 });
    expect((await f.selections.get(siteId))!.plan.selections.map(({ contractId }) => contractId)).toEqual([
        "ulvia/payment",
    ]);
    expect(await f.releases.get("ulvia/emailer", "1.0.0")).not.toBeNull();
    expect(f.context.installations).toHaveLength(1);
});
test("retained workflows and Page capabilities block removal without changing selections", async () => {
    const f = await fixture();
    for (const use of [
        { requirements: [{ contractId: "ulvia/emailer", capabilityId: "send", location: "page:/contact" }] },
        { contracts: [{ contractId: "ulvia/emailer", location: "workflow:trigger" }], requirements: [] },
    ]) {
        f.setEvidence({ complete: true, revision: "usage:2", unknown: [], ...use });
        await expect(f.service.uninstall(siteId, "ulvia/emailer", 1)).rejects.toMatchObject({
            code: "uninstallation_blocked",
            issues: expect.arrayContaining([
                expect.objectContaining({ location: expect.stringMatching(/page:|workflow:/) }),
            ]),
        });
        expect((await f.selections.get(siteId))!.revision).toBe(1);
        expect(await f.storage.getActive(siteId)).toBeNull();
    }
});
test("native selections, dependency graphs, missing evidence and cross-instance access refuse", async () => {
    const f = await fixture(["ulvia/emailer"]);
    await expect(f.service.uninstall(siteId, "ulvia/emailer", 1)).rejects.toMatchObject({
        code: "uninstallation_blocked",
    });
    await expect(f.service.uninstall("other-site", "ulvia/payment", 0)).rejects.toMatchObject({ status: 404 });
    await expect(f.service.uninstall(siteId, "ulvia/payment", 0)).rejects.toMatchObject({ status: 409 });
    await f.selections.replace(siteId, [await f.select("ulvia/payment"), await f.select("ulvia/commerce")], 1);
    await expect(f.service.uninstall(siteId, "ulvia/payment", 2)).rejects.toMatchObject({
        code: "uninstallation_blocked",
    });
    f.setEvidence({ complete: false, revision: "usage:missing", requirements: [], unknown: ["Missing consumer"] });
    await expect(f.service.uninstall(siteId, "ulvia/commerce", 2)).rejects.toMatchObject({
        code: "uninstallation_blocked",
    });
    expect((await f.selections.get(siteId))!.revision).toBe(2);
});
test("removing a contract drops its own deny grants and retains unrelated grants", async () => {
    const f = await fixture();
    await f.selections.replace(siteId, (await f.selections.get(siteId))!.plan.selections, 1, {
        default: "allow-selected",
        denied: [
            { contractId: "ulvia/emailer", capabilityId: "send" },
            { contractId: "ulvia/payment", capabilityId: "pay" },
        ],
    });
    expect((await f.service.uninstall(siteId, "ulvia/emailer", 2)).status).toBe("completed");
    expect((await f.selections.get(siteId))!.grants.denied).toEqual([
        { contractId: "ulvia/payment", capabilityId: "pay" },
    ]);
});

test("a cancelled contract removal permits a fresh reviewed attempt at the same selection revision", async () => {
    const f = await fixture();
    const claim = f.storage.claimMaintenance.bind(f.storage);
    let cancelledId = "";
    f.storage.claimMaintenance = (siteId, id) => {
        cancelledId = id;
        f.setEvidence({ complete: true, revision: "usage:changed", requirements: [], unknown: [] });
        return claim(siteId, id);
    };
    await expect(f.service.uninstall(siteId, "ulvia/emailer", 1)).rejects.toMatchObject({ status: 409 });
    expect((await f.selections.get(siteId))!.revision).toBe(1);
    expect((await f.service.resume(siteId, cancelledId)).status).toBe("cancelled");
    f.storage.claimMaintenance = claim;
    const result = await f.service.uninstall(siteId, "ulvia/emailer", 1);
    expect(result.status).toBe("completed");
    expect(result.id).not.toBe(cancelledId);
    expect(await f.service.uninstall(siteId, "ulvia/emailer", 1)).toEqual(result);
    expect((await f.storage.get(siteId, cancelledId, "contracts"))!.status).toBe("cancelled");
});

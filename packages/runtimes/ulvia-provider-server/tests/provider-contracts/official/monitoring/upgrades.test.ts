import { expect, test } from "bun:test";
import { ContractUpgradeService } from "@bernouy/repository/providers/selections";
import { MemorySiteUpgradeStorage } from "@bernouy/repository/upgrades";
import { createNativeContractUpgrades } from "../../../../src/runtime/gateway/native/contractUpgrades";
import { monitoringUpgradeFixture } from "./fixture";

test("reviewed upgrades refuse native Monitoring removal, redirect and repinning without changing state", async () => {
    const { store, dependencies, pin, foreign, analysis } = await monitoringUpgradeFixture();
    const upgrades = createNativeContractUpgrades(store, dependencies, new MemorySiteUpgradeStorage(), analysis);
    const before = await store.get(pin.siteId);
    for (const target of [
        foreign,
        [],
        [{ ...pin, version: "2.0.0" }],
        [{ ...pin, digest: `sha256:${"b".repeat(64)}` }],
    ]) {
        const blocked = await upgrades.plan(pin.siteId, target);
        expect(blocked.status).toBe("blocked");
        expect(blocked.issues.some(({ code }) => code === "protected-selection")).toBe(true);
        await expect(upgrades.apply(pin.siteId, target, undefined, blocked.planDigest)).rejects.toThrow();
        expect(await store.get(pin.siteId)).toEqual(before);
    }
    const legitimate = await upgrades.plan(pin.siteId, [pin]);
    expect(legitimate.status).toBe("applicable");
    expect((await upgrades.apply(pin.siteId, [pin], undefined, legitimate.planDigest)).status).toBe("completed");
    expect((await store.get(pin.siteId))?.plan.selections).toEqual([pin]);
});

test("resuming a pre-fix applying upgrade cannot bypass native Monitoring protection", async () => {
    const { store, dependencies, pin, foreign, analysis } = await monitoringUpgradeFixture();
    const storage = new MemorySiteUpgradeStorage();
    const interrupted = new ContractUpgradeService(
        {
            get: (site) => store.get(site),
            replace: async () => {
                throw new Error("crash before commit");
            },
        },
        dependencies,
        storage,
        { ...analysis, protectedContracts: ["ulvia/cms.installations"] },
    );
    const old = await interrupted.plan(pin.siteId, foreign);
    expect(old.status).toBe("applicable");
    await expect(interrupted.apply(pin.siteId, foreign, undefined, old.planDigest)).rejects.toThrow(
        "crash before commit",
    );
    const active = await storage.getActive(pin.siteId);
    expect(active?.status).toBe("applying");
    const before = await store.get(pin.siteId);
    const patched = createNativeContractUpgrades(store, dependencies, storage, analysis);
    await expect(patched.resume(pin.siteId, active!.id)).rejects.toThrow();
    expect(await store.get(pin.siteId)).toEqual(before);
});

import { createInstanceProvisioningTarget } from "../../../../src/runtime/instances/instanceProvisioning";
import { expect, test } from "bun:test";
import { SystemBootstrap } from "../../../../src/runtime/instances/system/execution/SystemBootstrap";
import { bundledBootstrapSources } from "../../../../src/runtime/instances/system/bootstrap";

test("system bootstrap loads one immutable Provider-only SDK snapshot", async () => {
    const sources = bundledBootstrapSources();
    expect(Object.keys(sources)).toEqual(["providers"]);
    const bootstrap = new SystemBootstrap(sources);
    const base = await bootstrap.current();
    const same = await bootstrap.current();
    expect(base.contracts.some(({ contractId }) => contractId === "ulvia/repository")).toBe(false);
    expect(base.contracts.some(({ contractId }) => contractId === "ulvia/cms.hosting")).toBe(false);
    const control = await bootstrap.control();
    expect(control.contracts.some(({ contractId }) => contractId === "ulvia/cms.hosting")).toBe(true);
    expect(control.contracts.some(({ contractId }) => contractId === "ulvia/repository")).toBe(false);
    expect(control.manifest.digest).toBe(base.manifest.digest);
    expect(base.manifest).toBe(same.manifest);
    expect(await bootstrap.contracts(base)).toHaveLength(base.contracts.length);
    await expect(
        bootstrap.contracts({ ...base, manifest: { ...base.manifest, digest: `sha256:${"f".repeat(64)}` } }),
    ).rejects.toThrow("does not retain");
}, 30_000);

test("fresh execution uses agents and a reviewed additive transition selects agents without removing an installed family", async () => {
    const bootstrap = new SystemBootstrap(bundledBootstrapSources(), true);
    const fresh = await bootstrap.current();
    const kit = await bootstrap.available();
    const old = kit.contracts.find((pin) => pin.contractId === "ulvia/cms.agents")!;
    expect(old.version).toBe("1.1.1");
    expect(fresh.contracts.find((pin) => pin.contractId === "ulvia/agents")?.version).toBe("2.3.0");
    expect(fresh.contracts.some((pin) => pin.contractId === old.contractId)).toBe(false);
    const disabled = await new SystemBootstrap(bundledBootstrapSources()).current();
    expect(disabled.contracts.some((pin) => ["ulvia/agents", old.contractId].includes(pin.contractId))).toBe(false);
    expect(
        (await bootstrap.control()).contracts.some((pin) => ["ulvia/agents", old.contractId].includes(pin.contractId)),
    ).toBe(false);
    const source = {
        ...fresh,
        contracts: [...fresh.contracts.filter((pin) => pin.contractId !== "ulvia/agents"), old],
    };
    const before = structuredClone(source);
    const target = await bootstrap.upgrade(source);
    expect(source).toEqual(before);
    expect(target.contracts.some((pin) => pin.contractId === "ulvia/agents")).toBe(true);
    expect(target.contracts.find((pin) => pin.contractId === old.contractId)).toEqual(old);
    expect(target.contracts.filter((pin) => !["ulvia/agents", old.contractId].includes(pin.contractId))).toEqual(
        fresh.contracts.filter((pin) => pin.contractId !== "ulvia/agents"),
    );
}, 30_000);

test("manifest-only system updates refresh reviewed authority without replacing other Provider selections", async () => {
    const pin = { contractId: "ulvia/agents", version: "2.2.0", digest: `sha256:${"a".repeat(64)}` };
    const local = { ...pin, installationId: "local-installation", siteId: "default" };
    const foreign = {
        contractId: "example/tools",
        version: "1.0.0",
        digest: `sha256:${"b".repeat(64)}`,
        installationId: "foreign-installation",
        siteId: "default",
    };
    const nextDigest = `sha256:${"c".repeat(64)}`;
    const selected = {
        revision: 7,
        plan: {
            selections: [local, foreign],
            authority: {
                providers: [{ installationId: local.installationId, manifestDigest: `sha256:${"d".repeat(64)}` }],
            },
        },
    };
    const mutations: unknown[] = [];
    let leaseLost = false;
    const target = createInstanceProvisioningTarget({
        installAccountTemplates: false,
        composition: {
            runtime: { report: { instanceId: "instance" } },
            gateway: { siteId: "default", selections: { get: async () => selected } },
            management: {
                list: async () => ({
                    installations: [
                        {
                            id: local.installationId,
                            providerId: "ulvia/primary-provider",
                            accountId: "instance",
                            manifestDigest: nextDigest,
                        },
                    ],
                    selected: [local, foreign],
                }),
                replaceSelections: async (input: unknown) => {
                    mutations.push(structuredClone(input));
                    selected.plan.authority.providers[0]!.manifestDigest = nextDigest;
                },
            },
            pairOfficialProvider: async () => {},
        },
    } as unknown as Parameters<typeof createInstanceProvisioningTarget>[0]);
    const plan = {
        manifest: { providerId: "ulvia/primary-provider", version: "3.2.0", digest: nextDigest },
        contracts: [pin],
    };
    const transition = {
        throwIfLeaseLost() {
            if (leaseLost) {
                throw new Error("Transition lease lost");
            }
        },
    } as Parameters<typeof target.selectContracts>[1];
    await target.selectContracts(plan, transition);
    expect(mutations).toEqual([
        { expectedRevision: 7, selections: [foreign, { ...pin, installationId: local.installationId }] },
    ]);
    await target.selectContracts(plan, transition);
    expect(mutations).toHaveLength(1);
    leaseLost = true;
    await expect(target.selectContracts(plan, transition)).rejects.toThrow("lease lost");
    expect(mutations).toHaveLength(1);
});

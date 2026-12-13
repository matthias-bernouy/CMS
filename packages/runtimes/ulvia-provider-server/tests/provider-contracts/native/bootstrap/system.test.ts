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

test("execution Sources remain exact, opt-in and separate from operator diagnostics", async () => {
    const bootstrap = new SystemBootstrap(bundledBootstrapSources(), true);
    const fresh = await bootstrap.current();
    const ids = ["ulvia/agents", "ulvia/llm", "ulvia/sandbox"];
    const active = fresh.sources!.filter((pin) => ids.includes(pin.sourceId));
    expect(active.map((pin) => pin.sourceId).sort()).toEqual(ids);
    expect(active.find((pin) => pin.sourceId === "ulvia/agents")?.version).toBe("2.3.0");
    const kit = await bootstrap.available();
    expect(kit.sources!.some((pin) => ["ulvia/browser", "ulvia/cms.agents"].includes(pin.sourceId))).toBe(false);
    const disabled = await new SystemBootstrap(bundledBootstrapSources()).current();
    for (const plan of [disabled, await bootstrap.control(), await bootstrap.routing(), await bootstrap.tls()]) {
        expect(
            plan.sources!.some((pin) => ids.includes(pin.sourceId) || pin.sourceId === "ulvia/agents.operator"),
        ).toBe(false);
        expect(await bootstrap.contracts(plan)).toHaveLength(plan.sources!.length);
    }
    const operator = await bootstrap.clusterLogs();
    expect(operator.sources!.map((pin) => pin.sourceId).sort()).toEqual([
        "ulvia/agents.operator",
        "ulvia/cluster.logs",
    ]);
    expect(fresh.sources!.some((pin) => pin.sourceId === "ulvia/agents.operator")).toBe(false);
    expect((await bootstrap.upgrade(fresh)).sources).toEqual(fresh.sources);
    expect((await bootstrap.upgrade(disabled)).sources).toEqual(disabled.sources);
    const corrupted = fresh.sources!.map((pin) =>
        pin.sourceId === "ulvia/agents" ? { ...pin, digest: "sha256:" + "b".repeat(64) } : pin,
    );
    await expect(bootstrap.contracts({ ...fresh, sources: corrupted })).rejects.toThrow("exact Source pins");
    await expect(bootstrap.contracts({ ...fresh, sources: disabled.sources })).rejects.toThrow("exact Source pins");
    expect(await bootstrap.contracts(fresh)).toHaveLength(fresh.sources!.length);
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

import { expect, test } from "bun:test";
import { connectMetrics } from "../../../src/runtime/hosting/metrics";

test("an arbitrary selected contract cannot start collection of shared host process telemetry", async () => {
    let lookups = 0;
    const gateway = {
        resolveTarget: async () => {
            lookups++;
            return { version: "1.0.0" };
        },
    };
    expect(
        await connectMetrics(gateway as never, { implementations: [] } as never, "https://hosting.test"),
    ).toBeUndefined();
    expect(lookups).toBe(0);
    const report = {
        implementations: [
            {
                contractId: "ulvia/cms.monitoring",
                version: "2.0.0",
                digest: `sha256:${"a".repeat(64)}`,
                status: "ready" as const,
            },
        ],
    };
    expect(await connectMetrics(gateway as never, report as never, "https://hosting.test")).toBeUndefined();
    expect(lookups).toBe(1);
});

test("same-version foreign targets cannot receive host telemetry and each legitimate send is pinned", async () => {
    const digest = `sha256:${"a".repeat(64)}`;
    const report = {
        providerId: "ulvia/primary-provider",
        instanceId: "instance:test",
        account: { id: "instance:test", label: "Test" },
        implementations: [{ contractId: "ulvia/cms.monitoring", version: "1.0.0", digest, status: "ready" as const }],
    };
    const target = {
        providerId: report.providerId,
        installationId: "native",
        endpoint: "https://hosting.test",
        accountId: report.account.id,
        instanceId: report.instanceId,
        version: "1.0.0",
        digest,
    };
    let selected = target;
    const sent: any[] = [];
    const gateway = {
        resolveCapability: async () => ({ version: "1.0.0" }),
        resolveTarget: async () => selected,
        invoker: {
            invoke: async (invocation: any) => {
                sent.push(invocation);
                return { kind: "success", output: { accepted: true } };
            },
        },
    };
    for (const mismatch of [
        { providerId: "tenant/monitor" },
        { endpoint: "https://foreign.test" },
        { accountId: "instance:other" },
        { instanceId: "instance:other" },
        { digest: `sha256:${"b".repeat(64)}` },
    ]) {
        selected = { ...target, ...mismatch };
        const rejected = await connectMetrics(gateway as never, report, "https://hosting.test");
        if (rejected) {
            await rejected.close();
        }
        expect(rejected).toBeUndefined();
    }
    expect(sent).toHaveLength(0);
    selected = target;
    const collector = await connectMetrics(gateway as never, report, "https://hosting.test");
    expect(collector).toBeDefined();
    await collector!.flush();
    selected = { ...target, installationId: "foreign", endpoint: "https://foreign.test" };
    await collector!.close();
    expect(sent).toHaveLength(2);
    const { providerId: _, ...expectedTarget } = target;
    for (const invocation of sent) {
        expect(invocation.expectedTarget).toEqual(expectedTarget);
    }
});

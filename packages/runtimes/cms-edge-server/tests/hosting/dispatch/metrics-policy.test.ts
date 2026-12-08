import { expect, test } from "bun:test";
import { connectMetrics } from "../../../src/runtime/hosting/metrics";

test("an arbitrary selected contract cannot start collection of shared host process telemetry", async () => {
    let lookups = 0;
    const gateway = {
        resolveCapability: async () => {
            lookups++;
            return { version: "1.0.0" };
        },
    };
    expect(await connectMetrics(gateway as never, { implementations: [] })).toBeUndefined();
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
    expect(await connectMetrics(gateway as never, report)).toBeUndefined();
    expect(lookups).toBe(1);
});

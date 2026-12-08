import { expect, test } from "bun:test";
import { executeCapability } from "@bernouy/ulvia-sdk/local";
import { compileContract } from "@bernouy/ulvia-sdk/build";
import { monitoringFeature } from "../src/capabilities/feature";
import type { MonitoringServices } from "../src/interfaces/Monitoring";
import { MetricsWindow } from "../src/core/MetricsWindow";
import { batch, now, query, processSample } from "./fixture";

function fixture() {
    let administrator = true;
    let reads = 0;
    const metrics = new MetricsWindow(() => now);
    const services: MonitoringServices = {
        monitoring: {
            authority: {
                assertAdministrator: async (actor) => {
                    if (!administrator || actor.instanceId !== "control" || actor.subjectId !== "admin") {
                        throw new Error("forbidden");
                    }
                },
            },
            metrics,
            process: () => processSample,
            logs: {
                query: async () => {
                    reads++;
                    return { sources: [], partial: false, from: query.from, to: query.to, items: [], nextCursor: null };
                },
                get: async () => ({ sources: [], partial: false, entry: null }),
                aggregate: async () => ({
                    sources: [],
                    partial: false,
                    from: query.from,
                    to: query.to,
                    total: 0,
                    groups: [],
                    truncated: false,
                }),
            },
        },
    };
    const context = {
        requestId: crypto.randomUUID(),
        siteId: "default",
        providerId: "ulvia/test",
        contractVersion: "1.0.0",
        subjectId: "admin",
        invocation: { instanceId: "control", contractId: "ulvia/cms.monitoring" },
    };
    return {
        services,
        context,
        metrics,
        reads: () => reads,
        revoke: () => {
            administrator = false;
        },
    };
}
test("monitoring compiles independently from the operator contract", async () => {
    const compiled = await compileContract(monitoringFeature);
    expect(compiled.release.contractId).toBe("ulvia/cms.monitoring");
    expect(compiled.release.capabilities).toHaveLength(6);
});
test("only fresh Control authority reads across instances; untrusted contexts do not read journals", async () => {
    const f = fixture();
    for (const context of [
        { ...f.context, subjectId: undefined },
        { ...f.context, systemServiceId: "cms-edge" },
        { ...f.context, sourceInstallationId: "provider" },
        { ...f.context, delegation: { ticket: "delegated", expiresAt: now + 60000 } },
        { ...f.context, controlAuthority: true as const },
        { ...f.context, invocation: { ...f.context.invocation, instanceId: "ordinary" } },
    ]) {
        await expect(
            executeCapability(monitoringFeature, "logs.query", {
                services: f.services,
                context,
                input: { instanceIds: ["a"] },
            }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(f.reads()).toBe(0);
    await executeCapability(monitoringFeature, "metrics.query", {
        services: f.services,
        context: f.context,
        input: query,
    });
    f.services.monitoring.logs.query = async () => {
        f.revoke();
        return { sources: [], partial: false, from: query.from, to: query.to, items: [], nextCursor: null };
    };
    await expect(
        executeCapability(monitoringFeature, "logs.query", {
            services: f.services,
            context: f.context,
            input: { instanceIds: ["a"] },
        }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
});
test("only the exact Edge machine can append, tenant identity comes from its signed invocation", async () => {
    const f = fixture();
    const input = batch();
    await expect(
        executeCapability(monitoringFeature, "metrics.append", { services: f.services, context: f.context, input }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const context = {
        ...f.context,
        subjectId: undefined,
        systemServiceId: "cms-edge",
        invocation: { ...f.context.invocation, instanceId: "a" },
    };
    await executeCapability(monitoringFeature, "metrics.append", { services: f.services, context, input });
    expect(f.metrics.query(query).points).toMatchObject([{ instanceId: "a", requests: 1 }]);
    expect(() => f.metrics.append("a", { ...input, instanceId: "b" } as never)).toThrow();
    for (const patch of [
        { subjectId: "admin" },
        { systemServiceId: "ulvia-provider" },
        { sourceInstallationId: "foreign" },
        { rootRequestId: "delegated" },
        { delegation: { ticket: "delegated", expiresAt: now + 60000 } },
    ]) {
        await expect(
            executeCapability(monitoringFeature, "metrics.append", {
                services: f.services,
                context: { ...context, ...patch },
                input,
            }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(f.metrics.query(query).points[0]?.requests).toBe(1);
});

import { expect, test } from "bun:test";
import { instanceContainers } from "../instance/containers";
import { repositoryApi } from "../instance/repository/client";
import { buildDnsProgram, startDnsService } from "../../performance/harness/services/dns/container";
import { monitoringClient } from "./client";
import { exerciseHosting } from "./hosting";
import type { DnsControl } from "../../performance/harness/services/dns/client";

const enabled = process.env.ULVIA_RUN_CONTROL_MONITORING === "1";
test.skipIf(!enabled)(
    "Control administers real local instances, reads other journals and receives actual HTTP telemetry",
    async () => {
        const images = {
            edge: process.env.ULVIA_INSTANCE_EDGE_DOCKER_IMAGE!,
            provider: process.env.ULVIA_INSTANCE_PROVIDER_DOCKER_IMAGE!,
        };
        if (!images.edge || !images.provider) {
            throw new Error("Control monitoring requires exact local candidate images");
        }
        const built = await buildDnsProgram();
        let dns: DnsControl | undefined;
        const stack = await instanceContainers(images, undefined, undefined, true, undefined, async (cluster) => {
            const service = await startDnsService(cluster, images.edge, built);
            dns = service.control;
            return service.providerOptions;
        });
        try {
            const controlActor = await repositoryApi(stack.control.origin).session(
                stack.control.administrator.email,
                stack.control.administrator.password,
            );
            const control = monitoringClient(stack.control.origin, controlActor);
            const tenantActor = await repositoryApi(stack.cmsUrl).session(
                stack.administrator.email,
                stack.administrator.password,
            );
            const tenant = monitoringClient(stack.cmsUrl, tenantActor);
            await exerciseHosting(control, stack.control.origin, dns!);
            const input = { instanceIds: [stack.instanceId], limit: 2 };
            const forbidden = await tenant.request("ulvia/cms.monitoring", "logs.query", input);
            expect(forbidden.status).toBe(403);
            await forbidden.body?.cancel();
            const before = await control.monitoring("logs.query", input);
            expect(before.sources).toMatchObject([{ instanceId: stack.instanceId, status: "available" }]);
            expect(before.items.length).toBeGreaterThan(0);
            expect(before.items.every((item: { instanceId: string }) => item.instanceId === stack.instanceId)).toBe(
                true,
            );
            if (before.nextCursor) {
                const next = await control.monitoring("logs.query", {
                    ...input,
                    from: before.from,
                    to: before.to,
                    cursor: before.nextCursor,
                });
                expect(
                    next.items
                        .map((row: { id: string }) => row.id)
                        .some((id: string) => before.items.some((row: { id: string }) => row.id === id)),
                ).toBe(false);
            }
            const detail = await control.monitoring("logs.get", {
                instanceId: stack.instanceId,
                id: before.items[0].id,
            });
            expect(detail.entry.instanceId).toBe(stack.instanceId);
            const aggregate = await control.monitoring("logs.aggregate", {
                instanceIds: [stack.instanceId],
                groupBy: "instanceId",
            });
            expect(aggregate.total).toBeGreaterThan(0);
            await Promise.all(
                Array.from({ length: 10 }, async () => {
                    const response = await fetch(`${stack.cmsUrl}/control-monitoring-404`);
                    expect(response.status).toBe(404);
                    await response.body?.cancel();
                }),
            );
            // A minute may just have started; allow its completion plus one collector interval.
            const deadline = Date.now() + 110000;
            let received = false;
            while (Date.now() < deadline) {
                const to = Math.floor(Date.now() / 60000) * 60000;
                const output = await control.monitoring("metrics.query", {
                    instanceIds: [stack.instanceId],
                    from: new Date(to - 300000).toISOString(),
                    to: new Date(to).toISOString(),
                    intervalSeconds: 60,
                });
                if (output.points.some((point: { clientErrors: number }) => point.clientErrors >= 10)) {
                    received = true;
                    expect(output.latency).toBe("response-headers-histogram-upper-bound-v1");
                    break;
                }
                await Bun.sleep(2000);
            }
            expect(received, "real Edge completions must reach Control without reading diagnostic logs").toBe(true);
            const processes = await control.monitoring("processes.query", {});
            expect(processes.scope).toBe("shared-processes");
            expect(processes.samples.map((sample: { service: string }) => sample.service)).toContain("cms-edge");
            expect(processes.samples.every((sample: { residentBytes: number }) => sample.residentBytes > 0)).toBe(true);
            const forged = await repositoryApi(stack.cmsUrl).request(
                "ulvia/cms.monitoring",
                "/monitoring/metrics.append",
                "POST",
                {},
                tenantActor,
            );
            expect(forged.status).not.toBe(200);
            await forged.body?.cancel();
            await stack.restartProvider();
            expect((await control.monitoring("logs.query", input)).items.length).toBeGreaterThan(0);
            const restarted = await control.monitoring("processes.query", {});
            expect(restarted.samples[0].nodeId).not.toBe(processes.samples[0].nodeId);
        } catch (cause) {
            throw new Error(`${String(cause)}\n${await stack.diagnostics()}`, { cause });
        } finally {
            await stack.close();
        }
    },
    600000,
);

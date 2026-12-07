import { expect } from "bun:test";
import type { connectClient } from "./client";

export async function exerciseObservabilityClient(
    connection: Awaited<ReturnType<typeof connectClient>>,
    logId: string,
) {
    const capabilities = connection.capabilities.filter(
        (capability) => capability.contractId === "ulvia/cms.observability",
    );
    expect(capabilities.map(({ id }) => id).sort()).toEqual(["logs.aggregate", "logs.get", "logs.query"]);
    const filter = { event: "docker.scope.probe", timeField: "receivedAt" };
    const query = await connection.call("ulvia/cms.observability", "logs.query", { ...filter, limit: 1 });
    expect(query.items.map((entry: { id: string }) => entry.id)).toEqual([logId]);
    const detail = await connection.call("ulvia/cms.observability", "logs.get", { id: logId });
    expect(detail).toMatchObject({ id: logId, event: "docker.scope.probe" });
    expect(JSON.stringify(detail)).not.toContain("do-not-persist");
    const aggregate = await connection.call("ulvia/cms.observability", "logs.aggregate", {
        ...filter,
        groupBy: "level",
    });
    expect(aggregate).toMatchObject({ total: 1, groups: [{ key: "error", count: 1 }] });
    await expect(
        connection.call("ulvia/cms.observability", "logs.query", { ...filter, instanceId: "another-instance" }),
    ).rejects.toThrow();
}

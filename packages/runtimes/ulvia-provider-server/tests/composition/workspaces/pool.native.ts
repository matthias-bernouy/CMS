import { expect } from "bun:test";
import { join } from "node:path";
import { WorkspacePool } from "@bernouy/sandbox-service";
import { readWorkspaceNodes } from "../../../src/runtime/instances/composition/execution/accounting/workspaces/configuration";
import { workspaceTransport } from "../../../src/runtime/instances/composition/execution/accounting/workspaces/transport";
import { poolDatabase, provisionWorker, stopWorker } from "./fixture.native";
const image = Bun.argv[2];
if (!image?.startsWith("/")) {
    throw new Error("An exact immutable workstation receipt is required");
}
const a = await provisionWorker(image, "pool-proof-a"),
    b = await provisionWorker(image, "pool-proof-b"),
    f = await poolDatabase();
const signal = () => AbortSignal.timeout(180000),
    nodes = [...(await readWorkspaceNodes(a.nodesFile)), ...(await readWorkspaceNodes(b.nodesFile))];
const workers = await workspaceTransport(nodes, async () => ({ call: async () => ({ value: 42 }), signal: signal() }));
const reopen = () => new WorkspacePool({ store: f.store, accounting: f.accounting, workers });
const owner = JSON.stringify([f.instanceId, "default", "installation-a"]),
    other = JSON.stringify([f.instanceId, "default", "installation-b"]),
    id = crypto.randomUUID();
let pool = reopen();
try {
    process.stdout.write("stage: native Mongo quota and encrypted pool\n");
    const active = await pool.create(owner, id, signal());
    expect((await f.store.read())!.entries[0]!.nodeId).toBe("pool-proof-a");
    await pool.execute(
        owner,
        {
            workspaceId: id,
            expectedIncarnation: active.incarnation,
            executionId: crypto.randomUUID(),
            code: "globalThis.poolProof=42; await Bun.write('/workspace/pool.txt','retained-on-node-a');console.log(await ulvia.call('proof'));",
        },
        signal(),
        async () => {},
    );
    await expect(pool.get(other, id, signal())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await pool.suspend(owner, { workspaceId: id, expectedIncarnation: active.incarnation }, signal());
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(0);
    expect((await f.quotas.usage()).reserved["sandbox.diskBytes"]).toBe(2 * 1024 ** 3);
    await stopWorker(a.configurationFile);
    pool = reopen();
    await expect(pool.resume(owner, { workspaceId: id, expectedIncarnation: 1 }, signal())).rejects.toThrow();
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(1);
    await expect(pool.create(other, crypto.randomUUID(), signal())).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect((await f.store.read())!.entries).toHaveLength(1);
    expect((await f.store.read())!.entries[0]!.nodeId).toBe("pool-proof-a");
    await provisionWorker(image, "pool-proof-a");
    const restored = await pool.resume(owner, { workspaceId: id, expectedIncarnation: 1 }, signal());
    const result = await pool.execute(
        owner,
        {
            workspaceId: id,
            expectedIncarnation: restored.incarnation,
            executionId: crypto.randomUUID(),
            code: "console.log({memory:globalThis.poolProof,file:await Bun.file('/workspace/pool.txt').text()});",
        },
        signal(),
        async () => {},
    );
    expect(result.output).toContain("42");
    expect(result.output).toContain("retained-on-node-a");
    await pool.suspend(owner, { workspaceId: id, expectedIncarnation: restored.incarnation }, signal());
    await stopWorker(a.configurationFile);
    const secondId = crypto.randomUUID();
    await pool.create(other, secondId, signal());
    expect((await f.store.read())!.entries.find((e) => e.id === secondId)!.nodeId).toBe("pool-proof-b");
    await expect(pool.create(owner, crypto.randomUUID(), signal())).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect((await f.store.read())!.entries.filter((e) => e.view?.state !== "deleted")).toHaveLength(2);
    expect((await f.quotas.usage()).reserved["sandbox.diskBytes"]).toBe(4 * 1024 ** 3);
    expect((await pool.list(other, null, 50, signal())).items).toHaveLength(1);
    const second = await pool.get(other, secondId, signal());
    await pool.remove(
        other,
        { workspaceId: secondId, expectedIncarnation: second.incarnation, expectedRevision: second.revision },
        signal(),
    );
    await provisionWorker(image, "pool-proof-a");
    pool = reopen();
    const saved = await pool.get(owner, id, signal());
    await pool.remove(
        owner,
        { workspaceId: id, expectedIncarnation: saved.incarnation, expectedRevision: saved.revision },
        signal(),
    );
    expect((await pool.create(owner, id, signal())).state).toBe("deleted");
    const usage = await f.quotas.usage();
    expect(Object.values(usage.reserved).every((n) => n === 0)).toBe(true);
    await Bun.write(
        join(f.directory, "result.json"),
        JSON.stringify(
            {
                passed: true,
                exactNodeAffinity: true,
                noFailoverOnUnreachableWorker: true,
                savedMemoryAndFiles: true,
                encryptedMongoStateReopened: true,
                instanceWideStoredLimit: 2,
                instanceWideActiveLimit: 1,
                deletionSettlesAllReservations: true,
                usage,
                result,
            },
            null,
            2,
        ),
    );
    process.stdout.write(JSON.stringify({ passed: true, directory: f.directory, result }) + "\n");
} finally {
    await Bun.write(join(f.directory, "final-pool-state.json"), JSON.stringify(await f.store.read(), null, 2));
    for (const entry of (await f.store.read())!.entries) {
        if (JSON.parse(entry.owner)[0] !== f.instanceId) {
            throw new Error("Foreign native cleanup owner");
        }
        try {
            const current = await workers.cancelCreate(entry, signal());
            if (current.state !== "deleted") {
                await workers.remove(
                    {
                        ...entry,
                        operation: { kind: "remove", incarnation: current.incarnation, revision: current.revision },
                    },
                    signal(),
                );
            }
        } catch {
            process.stderr.write("Native fixture resource retained for inspection; no stopped worker was restarted\n");
        }
    }
    await Promise.allSettled([stopWorker(a.configurationFile), stopWorker(b.configurationFile)]);
    await f.db.dropDatabase();
    await f.mongo.close();
}

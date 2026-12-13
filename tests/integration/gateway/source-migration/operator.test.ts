import { test, expect } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm, rename, symlink, chmod } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { sourceStateOperatorLease } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/operator/lease";
import { readOperatorFile } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/operator/file";
import { assertOnlyMongoRunning } from "../../../../packages/runtimes/ulvia-cli/src/runtime/maintenance/migration/offline";
import { parseSourceMaintenancePlan } from "../../../../packages/runtimes/ulvia-cli/src/runtime/maintenance/migration/sources-protocol";

test("worker lease pins the private marker and complete checkpoint receipt; disappearance, replacement, links and malformed data refuse", async () => {
    const directory = await mkdtemp(join(tmpdir(), "ulvia-source-lease-"));
    const checkpoint = join(directory, "checkpoint");
    const marker = join(directory, "maintenance.json");
    const gate = JSON.stringify({ schema: "ulvia.maintenance-gate/v1" });
    const receipt = {
        schema: "ulvia.installation-backup/v1",
        id: crypto.randomUUID(),
        createdAt: "2026-12-13T10:00:00.000Z",
        data: "/owned",
        treeDigest: "a".repeat(64),
        files: 1,
        bytes: 42,
        deploymentId: crypto.randomUUID(),
        version: "1.0.27",
    };
    try {
        await mkdir(checkpoint, { mode: 0o700 });
        const path = join(checkpoint, "backup.json");
        await writeFile(marker, gate, { mode: 0o600 });
        await writeFile(path, JSON.stringify(receipt), { mode: 0o600 });
        const lease = await sourceStateOperatorLease(marker, checkpoint);
        await lease.assertMaintenance();
        expect(lease.checkpointId).toBe(receipt.id);
        await writeFile(join(directory, "replacement"), gate, { mode: 0o600 });
        await rename(join(directory, "replacement"), marker);
        await expect(lease.assertMaintenance()).rejects.toThrow("LEASE_CHANGED");
        const replaced = await sourceStateOperatorLease(marker, checkpoint);
        await rm(marker);
        await expect(replaced.assertMaintenance()).rejects.toThrow();
        await symlink(path, marker);
        await expect(sourceStateOperatorLease(marker, checkpoint)).rejects.toThrow();
        await rm(marker);
        await writeFile(marker, gate, { mode: 0o600 });
        for (const invalid of [
            { ...receipt, token: "never-read-a-secret" },
            { ...receipt, version: "" },
            { ...receipt, bytes: -1 },
            { ...receipt, treeDigest: "invalid" },
        ]) {
            await writeFile(path, JSON.stringify(invalid), { mode: 0o600 });
            await expect(sourceStateOperatorLease(marker, checkpoint)).rejects.toThrow("CHECKPOINT_INVALID");
        }
        await writeFile(path, "x".repeat(8193), { mode: 0o600 });
        await expect(readOperatorFile(path)).rejects.toThrow("FILE_INVALID");
        const fifo = join(directory, "fifo");
        expect(Bun.spawnSync(["mkfifo", fifo]).exitCode).toBe(0);
        await expect(readOperatorFile(fifo)).rejects.toThrow("FILE_INVALID");
        await writeFile(path, JSON.stringify(receipt), { mode: 0o600 });
        await chmod(path, 0o644);
        await expect(sourceStateOperatorLease(marker, checkpoint)).rejects.toThrow("FILE_INVALID");
        await expect(sourceStateOperatorLease(undefined, checkpoint)).rejects.toThrow("MAINTENANCE_REQUIRED");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("native worker requires exactly one owned Mongo container and a bounded closed checkpoint-bound response", () => {
    const id = "a".repeat(12);
    expect(() => assertOnlyMongoRunning(`${id} mongo\n`)).not.toThrow();
    for (const invalid of [
        "",
        id,
        `${id} mongo\n${id} provider`,
        `${id} mongo\n${id} proxy`,
        `${id} mongo\n${id} source-content`,
        `${id} mongo\n${id}`,
        `${id} mongo\n${id} mongo`,
        "x".repeat(8193),
    ]) {
        expect(() => assertOnlyMongoRunning(invalid)).toThrow();
    }
    const plan = {
        format: "ulvia-source-state-maintenance/v1",
        digest: `sha256:${"a".repeat(64)}`,
        checkpointId: crypto.randomUUID(),
        cluster: {
            format: "ulvia-official-source-cluster-plan/v1",
            digest: `sha256:${"b".repeat(64)}`,
            instances: 5,
            installations: 90,
        },
    };
    expect(parseSourceMaintenancePlan(JSON.stringify(plan))).toEqual(plan);
    for (const invalid of [
        { ...plan, secret: "never-accept" },
        { ...plan, checkpointId: "bad" },
        { ...plan, cluster: { ...plan.cluster, installations: 641 } },
        { ...plan, cluster: { ...plan.cluster, instances: -1 } },
    ]) {
        expect(() => parseSourceMaintenancePlan(JSON.stringify(invalid))).toThrow();
    }
});

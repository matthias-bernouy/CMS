import { createHash, randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { MongoClient } from "mongodb";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { ResourceQuotas, resourceNames } from "@bernouy/resource-quotas";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import type { ResourceVector } from "@bernouy/resource-quotas";
import { createEnvelopeSecretCrypto } from "../../../src/runtime/stores/envelopeCrypto";
import { workspaceAccounting } from "../../../src/runtime/instances/composition/execution/accounting/workspaces/accounting";
import { workspacePoolStore } from "../../../src/runtime/instances/composition/execution/accounting/workspaces/store";
import { PrivateRecords } from "../../../src/runtime/instances/composition/execution/stores/private";
import type { WorkspacePoolState } from "@bernouy/sandbox-service";
export const repository = resolve(import.meta.dir, "../../../../../..");
export async function provisionWorker(image: string, id: string) {
    const child = Bun.spawn(
        [
            process.execPath,
            "--no-macros",
            "run",
            join(repository, "infra/agent-platform/workstation/provision.ts"),
            image,
            id,
        ],
        { stdout: "pipe", stderr: "inherit" },
    );
    const output = await new Response(child.stdout).text();
    if ((await child.exited) || output.length > 32768) {
        throw new Error("Native pool worker provisioning failed");
    }
    return JSON.parse(output) as { nodesFile: string; configurationFile: string };
}
export async function stopWorker(file: string) {
    const pid = Number(await Bun.file(join(file, "../worker.pid")).text());
    const args = await Bun.file(`/proc/${pid}/cmdline`)
        .text()
        .catch(() => null);
    if (!args) {
        return;
    }
    if (!args.includes(file + "\0") || !args.includes("sandbox-worker/src/index.ts\0")) {
        throw new Error("Refusing a foreign worker process");
    }
    process.kill(pid, "SIGTERM");
    const deadline = Date.now() + 70000;
    while (
        (
            await Bun.file(`/proc/${pid}/cmdline`)
                .text()
                .catch(() => "")
        ).length
    ) {
        if (Date.now() > deadline) {
            throw new Error("Native pool worker failed to drain");
        }
        await Bun.sleep(50);
    }
}
export async function poolDatabase() {
    process.umask(0o077);
    const source = await Bun.file(join(repository, "artifacts/agent-system/visual/allocation.json")).json();
    const mongo = new MongoClient(source.mongoUrl);
    await mongo.connect();
    const instanceId = `instance-pool-${crypto.randomUUID()}`,
        db = mongo.db(`agent_workspace_pool_${crypto.randomUUID().replaceAll("-", "")}`);
    const directory = join(repository, "artifacts/agent-platform/workspaces", `pool-${crypto.randomUUID()}`);
    await mkdir(directory, { mode: 0o700 });
    const key = randomBytes(32).toString("hex");
    await Bun.write(join(directory, "key.json"), JSON.stringify({ fixture: key }));
    const cryptoFields = await createFieldCrypto(
        "default",
        await createEnvelopeSecretCrypto(db, {
            activeKeyId: "fixture",
            keysHex: { fixture: key },
            rotateOnStart: false,
        }),
        db,
    );
    const records = new PrivateRecords<WorkspacePoolState>(
        db,
        "sandbox_workspace_pools",
        instanceId,
        cryptoFields,
        4 * 1024 ** 2,
    );
    await records.init();
    await records.insert(instanceId, "allocation", 1, {
        format: "workspace-pool/v1",
        revision: 1,
        enabled: true,
        maximumWorkspaces: 2,
        maximumActive: 1,
        entries: [],
    });
    const limits = Object.fromEntries(resourceNames.map((name) => [name, 0])) as ResourceVector;
    Object.assign(limits, {
        "sandbox.environments": 2,
        "sandbox.active": 1,
        "sandbox.vcpus": 2,
        "sandbox.memoryBytes": 3 * 1024 ** 3,
        "sandbox.diskBytes": 4 * 1024 ** 3,
        "sandbox.snapshotBytes": 16 * 1024 ** 3,
    });
    const proofs = new Set<string>();
    const quotas = new ResourceQuotas({
        instanceId,
        store: new MongoQuotaStore(db),
        now: Date.now,
        authority: {
            administration: async () => {},
            policy: async () => {},
            usage: async () => {},
            source: async (owner) => {
                if (
                    owner.instanceId !== instanceId ||
                    !["installation-a", "installation-b"].includes(owner.installationId)
                ) {
                    throw new Error("Foreign quota owner");
                }
            },
            settlement: async (reservation) => {
                if (!proofs.has(reservation.id)) {
                    throw new Error("Trusted physical evidence required");
                }
            },
        },
    });
    await quotas.initialize(
        {
            revision: 1,
            enabled: true,
            limits,
            currency: "EUR",
            maxReservations: 64,
            retainedPeriods: 2,
            period: "utc-calendar-month",
        },
        { revision: 1, enabled: true, limits },
    );
    const accounting = workspaceAccounting({
        async hold(source, id, amounts, deadline = 253402214400000) {
            const tuple = JSON.parse(source),
                owner = { instanceId: tuple[0], installationId: tuple[2] };
            await quotas.reserve({ owner, id, jobId: id, epoch: 1, deadline, amounts });
            return { owner, id };
        },
        async stopped(source, id) {
            const tuple = JSON.parse(source);
            proofs.add(id);
            try {
                await quotas.settle({ instanceId: tuple[0], installationId: tuple[2] }, id, {});
            } finally {
                proofs.delete(id);
            }
        },
    });
    return {
        directory,
        instanceId,
        db,
        mongo,
        accounting,
        quotas,
        store: await workspacePoolStore(db, cryptoFields, instanceId),
        fingerprint: createHash("sha256").update(instanceId).digest("hex"),
    };
}

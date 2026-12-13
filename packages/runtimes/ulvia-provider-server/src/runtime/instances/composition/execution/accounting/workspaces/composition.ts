import { WorkspacePool } from "@bernouy/sandbox-service";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import { workspacePoolStore } from "./store";
import { workspaceTransport } from "./transport";
import { workspaceAccounting } from "./accounting";
import { readWorkspaceNodes } from "./configuration";
import type { ExecutionBudgets } from "../budgets";
import type { ResourceLifetime } from "../../../../InstanceResourcePool";
import type { ExecutionBridge } from "../../agent/engines/ports";
import type { WorkspaceAllocation } from "@bernouy/sandbox-service";
export async function composeWorkspacePool(options: {
    file: string;
    db: Db;
    crypto: FieldCrypto;
    instanceId: string;
    budgets: ExecutionBudgets;
    lifetime: ResourceLifetime;
    bridge(
        entry: WorkspaceAllocation,
        executionId: string,
        signal: AbortSignal,
    ): Promise<{
        call: ExecutionBridge;
        signal: AbortSignal;
        authorize?: () => Promise<void>;
        uncertain?: () => boolean;
    }>;
}) {
    const store = await workspacePoolStore(options.db, options.crypto, options.instanceId);
    if (!(await store.read())) {
        return null;
    }
    const held = new Map<string, () => void>();
    const refresh = async () => {
        const state = await store.read();
        if (!state) {
            throw new Error("Workspace allocation disappeared");
        }
        const active = new Set(state.entries.filter((e) => e.compute).map((e) => `${e.id}:${e.compute}`));
        for (const id of active) {
            if (!held.has(id)) {
                held.set(id, options.lifetime.retain());
            }
        }
        for (const [id, release] of held) {
            if (!active.has(id)) {
                release();
                held.delete(id);
            }
        }
    };
    const accounting = workspaceAccounting(options.budgets);
    const pool = new WorkspacePool({
        store: {
            read: store.read,
            async replace(value, expected) {
                const result = await store.replace(value, expected);
                if (result) {
                    await refresh();
                }
                return result;
            },
        },
        workers: await workspaceTransport(await readWorkspaceNodes(options.file), options.bridge),
        accounting,
    });
    await refresh();
    return {
        pool,
        async tick(signal: AbortSignal) {
            await pool.reconcile(signal);
            await refresh();
        },
        close() {
            for (const release of held.values()) {
                release();
            }
            held.clear();
        },
    };
}

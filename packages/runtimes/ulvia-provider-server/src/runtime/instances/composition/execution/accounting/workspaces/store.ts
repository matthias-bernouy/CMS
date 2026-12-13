import type { WorkspaceAllocation } from "@bernouy/sandbox-service";
import { parseWorkspacePool } from "@bernouy/sandbox-service";
import type { WorkspacePoolState, WorkspacePoolStore } from "@bernouy/sandbox-service";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import { PrivateRecords } from "../../stores/private";
export async function workspacePoolStore(db: Db, crypto: FieldCrypto, instanceId: string): Promise<WorkspacePoolStore> {
    const records = new PrivateRecords<WorkspacePoolState>(
        db,
        "sandbox_workspace_pools",
        instanceId,
        crypto,
        4 * 1024 ** 2,
    );
    const retired = new PrivateRecords<WorkspaceAllocation>(
        db,
        "sandbox_retired_workspaces",
        instanceId,
        crypto,
        16384,
    );
    await Promise.all([records.init(), retired.init()]);
    const validate = (id: string, value: WorkspaceAllocation) => {
        const entry = parseWorkspacePool({
            format: "workspace-pool/v1",
            revision: 1,
            enabled: false,
            maximumWorkspaces: 1,
            maximumActive: 1,
            entries: [value],
        }).entries[0]!;
        if (entry.id !== id || entry.operation || entry.compute || entry.view?.state !== "deleted") {
            throw new Error("Invalid retired workspace");
        }
        return entry;
    };
    const get = async (id: string) => {
        const value = await retired.get(instanceId, id);
        if (!value) {
            return null;
        }
        return validate(id, value);
    };
    return {
        retired: {
            get,
            async put(input) {
                const entry = validate(input.id, input);
                if (
                    !(await retired.insert(instanceId, entry.id, 1, entry)) &&
                    JSON.stringify(await get(entry.id)) !== JSON.stringify(entry)
                ) {
                    throw new Error("Retired workspace identity conflict");
                }
            },
        },
        async read() {
            const value = await records.get(instanceId, "allocation");
            return value ? parseWorkspacePool(value) : null;
        },
        replace: (value, expected) => records.replace(instanceId, "allocation", value.revision, expected, value),
    };
}

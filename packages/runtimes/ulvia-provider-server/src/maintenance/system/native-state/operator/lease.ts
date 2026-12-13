import { join } from "node:path";
import { createHash } from "node:crypto";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { readOperatorFile } from "./file";

/** CLI owns stopping containers and verifying the complete cold snapshot. Worker retains its gate/receipt lease. */
export async function sourceStateOperatorLease(marker: string | undefined, checkpoint: string) {
    if (!marker) {
        throw new Error("SYSTEM_SOURCE_STATE_MAINTENANCE_REQUIRED");
    }
    const gate = await readOperatorFile(marker);
    const parsedGate = parseStrictJson(gate.text, 8192, 4) as Record<string, unknown>;
    if (
        !parsedGate ||
        Object.keys(parsedGate).join(",") !== "schema" ||
        parsedGate.schema !== "ulvia.maintenance-gate/v1"
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_MAINTENANCE_REQUIRED");
    }
    const path = join(checkpoint, "backup.json");
    const receipt = await readOperatorFile(path);
    const value = parseStrictJson(receipt.text, 8192, 4) as Record<string, unknown>;
    if (
        !value ||
        Object.keys(value).sort().join(",") !==
            "bytes,createdAt,data,deploymentId,files,id,schema,treeDigest,version" ||
        value.schema !== "ulvia.installation-backup/v1" ||
        typeof value.id !== "string" ||
        !/^[a-f0-9-]{36}$/u.test(value.id) ||
        typeof value.createdAt !== "string" ||
        !Number.isFinite(Date.parse(value.createdAt)) ||
        new Date(value.createdAt).toISOString() !== value.createdAt ||
        typeof value.data !== "string" ||
        !value.data.startsWith("/") ||
        value.data.length > 4096 ||
        typeof value.deploymentId !== "string" ||
        value.deploymentId.length < 1 ||
        value.deploymentId.length > 128 ||
        typeof value.version !== "string" ||
        value.version.length < 1 ||
        value.version.length > 128 ||
        typeof value.treeDigest !== "string" ||
        !/^[a-f0-9]{64}$/u.test(value.treeDigest) ||
        ![value.bytes, value.files].every((count) => Number.isSafeInteger(count) && Number(count) >= 0)
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_CHECKPOINT_INVALID");
    }
    return Object.freeze({
        checkpointId: value.id,
        checkpointCreatedAt: value.createdAt,
        checkpointDigest: createHash("sha256").update(receipt.text).digest("hex"),
        assertMaintenance: async () => {
            const currentGate = await readOperatorFile(marker);
            const currentReceipt = await readOperatorFile(path);
            if (
                currentGate.identity !== gate.identity ||
                currentGate.text !== gate.text ||
                currentReceipt.identity !== receipt.identity ||
                currentReceipt.text !== receipt.text
            ) {
                throw new Error("SYSTEM_SOURCE_STATE_MAINTENANCE_LEASE_CHANGED");
            }
        },
    });
}

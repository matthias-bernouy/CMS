import type { UlviaPaths } from "../../paths";
import { localServicesIdentity } from "../../stack/orchestration/state";
import { runCommand } from "../../process";

export function assertOnlyMongoRunning(text: string) {
    if (Buffer.byteLength(text) > 8192) {
        throw new Error("Owned running-container inventory exceeds its byte bound");
    }
    const rows = text.trim().split("\n").filter(Boolean);
    if (rows.length !== 1 || !/^[a-f0-9]{12,64} mongo$/u.test(rows[0]!)) {
        throw new Error("Stop all installation writers and normal ingress before native Source migration");
    }
}
export async function assertNativeMigrationStopped(paths: UlviaPaths) {
    const inventory = await runCommand([
        "docker",
        "ps",
        "--filter",
        `label=com.docker.compose.project=${localServicesIdentity(paths).projectName}`,
        "--format",
        '{{.ID}} {{.Label "com.docker.compose.service"}}',
    ]);
    assertOnlyMongoRunning(inventory.stdout);
}

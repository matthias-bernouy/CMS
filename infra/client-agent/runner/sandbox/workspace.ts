import { lstat, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
/** Previous worker files are untrusted. Reset only host-written runtime paths without following links. */
export async function prepareWorkerWorkspace(workspace: string, sdk: boolean): Promise<void> {
    await mkdir(workspace, { recursive: true, mode: 0o700 });
    const stat = await lstat(workspace);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error("Worker workspace must be a real directory");
    }
    await rm(join(workspace, "package.json"), { force: true });
    await rm(join(workspace, "node_modules"), { recursive: true, force: true });
    await rm(join(workspace, ".connection"), { recursive: true, force: true });
    await writeFile(join(workspace, "package.json"), '{"type":"module"}\n', { flag: "wx", mode: 0o600 });
    if (sdk) {
        await mkdir(join(workspace, "node_modules/@cyaxis/ulvia-sdk"), { recursive: true });
        await mkdir(join(workspace, ".connection"), { mode: 0o700 });
    }
}

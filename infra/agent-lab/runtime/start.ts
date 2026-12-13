import { open } from "node:fs/promises";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { loadConfig } from "./configuration";
import { startDeployment, wait } from "./infrastructure/deployment";
import { provision } from "./provision";
import { nativeRequest } from "../backend/gateway";
process.umask(0o077);
const workspace = resolve(import.meta.dir, "../../..");
const { config, path, directory } = await loadConfig(workspace);
await startDeployment(config, workspace);
const controlOrigin = config.origin.replace("agent.localhost", "control.localhost");
await wait(async () => (await nativeRequest(config, "/readyz", {}, controlOrigin)).ok);
await provision(config, path);
let ready = false;
try {
    ready = (
        await fetch(`${config.origin.replace("agent.localhost", "127.0.0.1")}/.cms/agent-lab/health`, {
            headers: { host: new URL(config.origin).host },
        })
    ).ok;
} catch {}
if (!ready) {
    const log = await open(join(directory, "server.log"), "a", 0o600);
    const child = spawn(process.execPath, ["run", resolve(import.meta.dir, "server.ts"), path], {
        cwd: workspace,
        detached: true,
        stdio: ["ignore", log.fd, log.fd],
    });
    child.unref();
    await log.close();
    await wait(
        async () =>
            (
                await fetch(`${config.origin.replace("agent.localhost", "127.0.0.1")}/.cms/agent-lab/health`, {
                    headers: { host: new URL(config.origin).host },
                })
            ).ok,
    );
}
console.log(`Ready: ${config.origin}/.cms/agent-lab`);
console.log(`Administrator credentials: ${join(directory, "administrator.json")}`);

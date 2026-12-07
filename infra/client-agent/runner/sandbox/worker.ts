import { prepareWorkerWorkspace } from "./workspace";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { image, root } from "../docker";
import type { Fixture } from "../docker";
import type { Variant, Connection } from "../types";
export async function startWorker(
    fixture: Fixture,
    directory: string,
    variant: Variant,
    connection: Connection,
    existingWorkspace?: string,
    sdkPackage?: string,
) {
    const workspace = existingWorkspace ?? join(directory, "workspace");
    await prepareWorkerWorkspace(workspace, variant === "sdk");
    const worker = `ulvia-worker-${crypto.randomUUID()}`;
    const args = [
        "run",
        "-d",
        "--rm",
        "--name",
        worker,
        "--network",
        fixture.network,
        "--cpus",
        "2",
        "--memory",
        "2g",
        "--pids-limit",
        "128",
        "--user",
        `${process.getuid!()}:${process.getgid!()}`,
        "--add-host",
        `site.localhost:${fixture.ip}`,
        "--mount",
        `type=bind,src=${workspace},dst=/trial`,
        "--mount",
        `type=bind,src=${fixture.node},dst=/usr/local/bin/node,readonly`,
        "--mount",
        `type=bind,src=${fixture.bun},dst=/usr/local/bin/bun,readonly`,
        "--env",
        "ULVIA_BENCH_ORIGIN",
        "--env",
        "ULVIA_BENCH_PAT",
        "--workdir",
        "/trial",
    ];
    if (variant === "sdk") {
        args.push(
            "--mount",
            `type=bind,src=${sdkPackage ?? join(root, "artifacts/client-sdk/consumer/node_modules/@cyaxis/ulvia-sdk")},dst=/trial/node_modules/@cyaxis/ulvia-sdk,readonly`,
        );
        await writeFile(
            join(workspace, ".connection/connection.json"),
            JSON.stringify({
                schema: "ulvia.http-client.v1",
                origin: connection.origin,
                token: connection.token,
                generation: crypto.randomUUID(),
            }),
            { mode: 0o600, flag: "wx" },
        );
        args.push("--env", "ULVIA_CLIENT_CONFIG_DIR=/trial/.connection");
    }
    args.push("--entrypoint", "/bin/sleep", image, "1800");
    const started = Bun.spawn(["docker", ...args], {
        env: { ...process.env, ULVIA_BENCH_ORIGIN: connection.origin, ULVIA_BENCH_PAT: connection.token },
        stdout: "ignore",
        stderr: "pipe",
    });
    if (await started.exited) {
        throw new Error(`Worker failed: ${await new Response(started.stderr).text()}`);
    }
    const configPath = join(directory, "connector.json");
    await writeFile(configPath, JSON.stringify({ ip: fixture.ip, token: connection.token, worker, variant }), {
        mode: 0o600,
    });
    return { workspace, worker, configPath };
}

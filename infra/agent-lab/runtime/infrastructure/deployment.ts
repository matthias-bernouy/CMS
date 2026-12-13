import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createLabNetwork } from "./network";
import type { LabConfig } from "../../backend/types";
export async function docker(args: string[], allowFailure = false) {
    const child = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe" });
    const [exit, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
    ]);
    if (exit && !allowFailure) {
        throw new Error(`Docker ${args[0]} failed: ${stderr.slice(-1000)}`);
    }
    return { exit, stdout };
}
export async function wait(probe: () => Promise<boolean>) {
    for (let attempt = 0; attempt < 150; attempt++) {
        if (await probe().catch(() => false)) {
            return;
        }
        await Bun.sleep(400);
    }
    throw new Error("Lab service readiness timed out; inspect the dedicated container logs");
}
export async function startDeployment(config: LabConfig, workspace: string) {
    const directory = config.root;
    const controlOrigin = config.origin.replace("agent.localhost", "control.localhost");
    if ((await docker(["network", "inspect", config.network], true)).exit) {
        await createLabNetwork(config.network, docker);
    }
    for (const name of ["mongo", "files"]) {
        await mkdir(join(directory, name), { recursive: true, mode: 0o700 });
    }
    async function container(suffix: string, alias: string, image: string, options: string[], command: string[] = []) {
        const name = `${config.network}-agent-${suffix}`;
        if ((await docker(["container", "inspect", name], true)).exit === 0) {
            await docker(["start", name]);
            return;
        }
        await docker([
            "run",
            "--detach",
            "--init",
            "--name",
            name,
            "--label",
            `io.ulvia.agent-lab=${workspace}`,
            "--network",
            config.network,
            "--network-alias",
            alias,
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges:true",
            "--pids-limit",
            "256",
            "--memory",
            "2g",
            "--cpus",
            "2",
            ...options,
            image,
            ...command,
        ]);
    }
    await container(
        "mongo",
        "mongo",
        "mongo:7.0.37",
        [
            "--user",
            `${process.getuid!()}:${process.getgid!()}`,
            "--mount",
            `type=bind,src=${join(directory, "mongo")},dst=/data/db`,
        ],
        ["mongod", "--bind_ip_all", "--quiet"],
    );
    const common = [
        "--read-only",
        "--tmpfs",
        "/tmp:rw,nosuid,nodev,size=128m",
        "--tmpfs",
        `${workspace}/artifacts:rw,nosuid,nodev,noexec,size=1m`,
        "--mount",
        `type=bind,src=${workspace},dst=${workspace},readonly`,
        "--workdir",
        workspace,
        "--entrypoint",
        "bun",
    ];
    await container(
        "provider",
        "ulvia-provider",
        config.image,
        [
            ...common,
            "--publish",
            "127.0.0.1:18503:5103",
            "--mount",
            `type=bind,src=${join(directory, "files")},dst=/var/lib/cms/files`,
            "--mount",
            `type=bind,src=${join(directory, "control-administrator.json")},dst=/run/control-administrator.json,readonly`,
            ...Object.entries({
                MODE: "PROD",
                MONGO_URL: "mongodb://mongo:27017/agent_lab_v2?retryWrites=false",
                CMS_FILES_DIR: "/var/lib/cms/files",
                CMS_SESSION_SECRET: config.sessionSecret,
                CMS_KEK_ACTIVE_ID: "lab",
                CMS_KEK_RING_JSON: JSON.stringify({ lab: config.kek }),
                ULVIA_EMBEDDING_MODEL_DIR: "/opt/ulvia/models",
                ULVIA_PROVIDER_HOST: "0.0.0.0",
                ULVIA_PROVIDER_PORT: "5103",
                ULVIA_PROVIDER_PUBLIC_URL: "http://ulvia-provider:5103",
                ULVIA_PROVIDER_OPERATOR_TOKEN: config.operatorToken,
                ULVIA_CONTROL_ORIGIN: controlOrigin,
                ULVIA_CONTROL_BOOTSTRAP_FILE: "/run/control-administrator.json",
                ULVIA_EDGE_ROUTING_SECRET: config.edgeSecret,
                ULVIA_HOSTING_PROXY_URL: "http://edge:3000",
            }).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
        ],
        ["--no-macros", "run", "packages/runtimes/ulvia-provider-server/src/index.ts"],
    );
    await wait(async () => (await fetch(`${config.providerUrl}/readyz`)).ok);
    await container(
        "edge",
        "edge",
        config.image,
        [
            "--no-healthcheck",
            ...common,
            "--publish",
            "127.0.0.1:18501:3000",
            "--env",
            "MODE=PROD",
            "--env",
            "CMS_HOST=0.0.0.0",
            "--env",
            "CMS_PORT=3000",
            "--env",
            "CMS_HOSTING_PROVIDER_URL=http://ulvia-provider:5103",
            "--env",
            `CMS_HOSTING_EDGE_SECRET=${config.edgeSecret}`,
        ],
        ["run", "packages/runtimes/cms-edge-server/src/index.ts"],
    );
}

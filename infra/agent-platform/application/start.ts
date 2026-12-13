import { mkdir, open, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { startLocalWorkspaceWorkers } from "./workers";
import { docker, wait } from "../../agent-lab/runtime/infrastructure/deployment";
import { createLabNetwork } from "../../agent-lab/runtime/infrastructure/network";
import { bunImage } from "../host-proof/assets";
process.umask(0o077);
const workspace = resolve(import.meta.dir, "../../..");
const root = process.env.ULVIA_APPLICATION_DIRECTORY
    ? resolve(process.env.ULVIA_APPLICATION_DIRECTORY)
    : join(workspace, "artifacts/agent-system");
await mkdir(root, { recursive: true, mode: 0o700 });
const configFile = join(root, "configuration.json");
if (!(await Bun.file(configFile).exists())) {
    await Bun.write(
        configFile,
        JSON.stringify({
            root,
            database: "agent_system_v2",
            origin: "http://agent-system.localhost:18800",
            creationKey: "native-agent-system-instance-v2",
            controlOrigin: "http://control.localhost:18800",
            network: `ulvia-lab-${createHash("sha256")
                .update(workspace + "/native-system")
                .digest("hex")
                .slice(0, 8)}`,
            operatorToken: randomBytes(32).toString("base64url"),
            edgeSecret: randomBytes(32).toString("base64url"),
            sessionSecret: randomBytes(32).toString("base64url"),
            kek: randomBytes(32).toString("hex"),
        }),
    );
    for (const name of ["administrator", "control-administrator"]) {
        await Bun.write(
            join(root, name + ".json"),
            JSON.stringify({
                email: name + "@example.test",
                password: `Agent-${randomBytes(24).toString("base64url")}!`,
            }),
        );
    }
}
const config = await Bun.file(configFile).json();
if (typeof config.database !== "string" || !/^[a-z][a-z0-9_]{0,62}$/u.test(config.database)) {
    throw new Error("An explicit local fixture database is required");
}
const previous = await Bun.file(join(workspace, "artifacts/agent-lab/config.json")).json();
if ((await docker(["network", "inspect", config.network], true)).exit) {
    await createLabNetwork(config.network, docker);
}
const network = JSON.parse((await docker(["network", "inspect", config.network])).stdout)[0];
const host = network.IPAM.Config[0].Gateway;
for (const name of ["mongo", "files", "models", "compute"]) {
    await mkdir(join(root, name), { recursive: true, mode: 0o700 });
}
async function container(suffix: string, alias: string, image: string, args: string[], command: string[]) {
    const name = `${config.network}-${suffix}`;
    if (!(await docker(["inspect", name], true)).exit) {
        await docker(["start", name]);
        return;
    }
    await docker([
        "run",
        "-d",
        "--name",
        name,
        "--network",
        config.network,
        "--network-alias",
        alias,
        "--label",
        `io.ulvia.agent-system=${workspace}`,
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges:true",
        "--pids-limit",
        "256",
        ...args,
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
        "--ulimit",
        "nofile=65536:65536",
        "--memory",
        "512m",
        "--cpus",
        "1",
        "--mount",
        `type=bind,src=${join(root, "mongo")},dst=/data/db`,
    ],
    ["mongod", "--bind_ip_all", "--quiet"],
);
const mongo = JSON.parse((await docker(["inspect", `${config.network}-mongo`])).stdout)[0].NetworkSettings.Networks[
    config.network
].IPAddress;
const executionProfile = await Bun.file(join(root, "execution-profile.json")).json();
if (executionProfile.format !== "execution-profile/v4") {
    throw new Error("Provision the explicit v4 execution profile and workspace worker before starting this fixture");
}
const port = Number(new URL(config.origin).port),
    edgePort = port + 1,
    relayPort = port + 3;
if (!Number.isInteger(port) || port < 1024 || port > 65532) {
    throw new Error("An explicit bounded local fixture port is required");
}

if (!(await Bun.file(join(root, "models/.ready")).exists())) {
    throw new Error(
        "Prepare repository-pinned public model assets with infra/models/prepare.ts before starting this fixture",
    );
}
async function startNative(name: string, args: string[], env: Record<string, string>, inherit = true) {
    const pidFile = join(root, name + ".pid");
    if (await Bun.file(pidFile).exists()) {
        const pid = Number(await Bun.file(pidFile).text());
        if (Number.isSafeInteger(pid) && pid > 1 && (await Bun.file(`/proc/${pid}/cmdline`).exists())) {
            return;
        }
    }
    const log = await open(join(root, name + ".log"), "a", 0o600);
    const child = spawn(process.execPath, args, {
        cwd: workspace,
        detached: true,
        stdio: ["ignore", log.fd, log.fd],
        env: { ...(inherit ? process.env : {}), ...env },
    });
    child.unref();
    await log.close();
    await Bun.write(pidFile, String(child.pid));
}
await mkdir(join(root, "capture-home"), { recursive: true, mode: 0o700 });
await startNative(
    "capture",
    [
        "--no-macros",
        "run",
        join(workspace, "packages/runtimes/ulvia-cli/src/index.ts"),
        "capture-worker",
        "--socket",
        join(root, "capture.sock"),
    ],
    {
        PATH: process.env.PATH!,
        HOME: join(root, "capture-home"),
        PLAYWRIGHT_BROWSERS_PATH: join(process.env.HOME!, ".cache/ms-playwright"),
    },
    false,
);
await wait(async () => (await stat(join(root, "capture.sock"))).isSocket());
await startLocalWorkspaceWorkers(root);
await startNative(
    "provider",
    ["--no-macros", "run", join(workspace, "packages/runtimes/ulvia-provider-server/src/index.ts")],
    {
        MODE: "PROD",
        MONGO_URL: `mongodb://${mongo}:27017/${config.database}?retryWrites=false`,
        CMS_FILES_DIR: join(root, "files"),
        CMS_SESSION_SECRET: config.sessionSecret,
        CMS_KEK_ACTIVE_ID: "system-lab",
        CMS_KEK_RING_JSON: JSON.stringify({ "system-lab": config.kek }),
        ULVIA_EMBEDDING_MODEL_DIR: join(root, "models"),
        ULVIA_PROVIDER_HOST: host,
        ULVIA_PROVIDER_PORT: "5103",
        ULVIA_PROVIDER_PUBLIC_URL: "http://ulvia-provider:5103",
        ULVIA_PROVIDER_OPERATOR_TOKEN: config.operatorToken,
        ULVIA_CONTROL_ORIGIN: config.controlOrigin,
        ULVIA_CONTROL_BOOTSTRAP_FILE: join(root, "control-administrator.json"),
        ULVIA_EDGE_ROUTING_SECRET: config.edgeSecret,
        ULVIA_HOSTING_PROXY_URL: `http://127.0.0.1:${edgePort}`,
        ULVIA_CAPTURE_SOCKET: join(root, "capture.sock"),
        ULVIA_EXECUTION_PROFILE_FILE: join(root, "execution-profile.json"),
    },
);
await wait(async () => (await fetch(`http://${host}:5103/readyz`)).ok);
await container(
    "relay",
    "ulvia-provider",
    bunImage,
    [
        "--read-only",
        "--memory",
        "64m",
        "--cpus",
        "0.5",
        "--mount",
        `type=bind,src=${join(import.meta.dir, "relay.mjs")},dst=/relay.mjs,readonly`,
        "--publish",
        `127.0.0.1:${relayPort}:5103`,
        "--entrypoint",
        "bun",
    ],
    ["/relay.mjs", host],
);
await container(
    "edge",
    "edge",
    previous.image,
    [
        "--read-only",
        "--memory",
        "1g",
        "--cpus",
        "2",
        "--tmpfs",
        "/tmp:rw,nosuid,nodev,size=128m",
        "--tmpfs",
        `${workspace}/artifacts:rw,nosuid,nodev,noexec,size=1m`,
        "--mount",
        `type=bind,src=${workspace},dst=${workspace},readonly`,
        "--workdir",
        workspace,
        "--publish",
        `127.0.0.1:${edgePort}:3000`,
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
        "--entrypoint",
        "bun",
    ],
    ["run", "packages/runtimes/cms-edge-server/src/index.ts"],
);
await startNative("proxy", ["--no-macros", join(import.meta.dir, "proxy.ts"), configFile], {});
await wait(
    async () =>
        (await fetch(`http://127.0.0.1:${port}/readyz`, { headers: { host: new URL(config.controlOrigin).host } })).ok,
);
console.log(`Native CMS system runtime ready: ${config.origin}/.cms/agents`);

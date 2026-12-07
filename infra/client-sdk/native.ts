import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

// Linux-only isolated integration runner: no host ports, no changes to existing services.
const root = resolve(import.meta.dir, "../..");
const node = Bun.which("node");
if (!node || process.getuid === undefined || process.getgid === undefined) {
    throw new Error("Native client verification needs Linux, Docker, Bun and Node");
}
const child = Bun.spawn(
    [
        "docker",
        "run",
        "--rm",
        "--name",
        `ulvia-client-native-${randomUUID()}`,
        "--user",
        `${process.getuid()}:${process.getgid()}`,
        ...["site", "control", "registry"].flatMap((host) => ["--add-host", `${host}.localhost:127.0.0.1`]),
        "--mount",
        `type=bind,src=${root},dst=${root}`,
        "--mount",
        `type=bind,src=${await realpath(node)},dst=/usr/local/bin/node,readonly`,
        "--mount",
        `type=bind,src=${await realpath(process.execPath)},dst=/usr/local/bin/bun,readonly`,
        "--workdir",
        root,
        "--env",
        "ULVIA_RUN_CLIENT_NATIVE=1",
        "--env",
        "ULVIA_DOCUMENTATION_MONGOD=/usr/bin/mongod",
        "--entrypoint",
        "/usr/local/bin/bun",
        "mongo:7.0.37",
        "test",
        "tests/integration/client-sdk/native.test.ts",
    ],
    { cwd: root, stdout: "inherit", stderr: "inherit" },
);
process.exitCode = await child.exited;

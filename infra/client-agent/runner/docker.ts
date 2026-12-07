import { createTestNetwork } from "../../../tests/integration/instance/containers/networks";
import { mkdir, realpath } from "node:fs/promises";
import { resolve, join } from "node:path";
import { randomUUID } from "node:crypto";
export const root = resolve(import.meta.dir, "../../..");
export const image = "mongo:7.0.37";
export async function docker(args: string[]) {
    const child = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe" });
    const [exit, output, error] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
    ]);
    if (exit) {
        throw new Error(`Docker ${args[0]} failed: ${error.slice(-4000)}`);
    }
    return output.trim();
}
export async function startFixture(directory: string, entrypoint = "infra/client-agent/fixture/host.ts") {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const network = `ulvia-mcp-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    await createTestNetwork(network, false);
    const name = `${network}-fixture`;
    const secret = randomUUID() + randomUUID();
    const node = await realpath(Bun.which("node")!);
    const bun = await realpath(process.execPath);
    const child = Bun.spawn(
        [
            "docker",
            "run",
            "--rm",
            "--name",
            name,
            "--network",
            network,
            "--user",
            `${process.getuid!()}:${process.getgid!()}`,
            "--publish",
            "127.0.0.1::19001",
            ...["site", "control", "registry"].flatMap((host) => ["--add-host", `${host}.localhost:127.0.0.1`]),
            "--mount",
            `type=bind,src=${root},dst=${root},readonly`,
            "--mount",
            `type=bind,src=${directory},dst=/out`,
            "--mount",
            `type=bind,src=${node},dst=/usr/local/bin/node,readonly`,
            "--mount",
            `type=bind,src=${bun},dst=/usr/local/bin/bun,readonly`,
            "--workdir",
            root,
            "--env",
            "ULVIA_BENCH_CONTROL_SECRET",
            "--env",
            "ULVIA_BENCH_READY_FILE=/out/ready.json",
            "--env",
            "ULVIA_DOCUMENTATION_MONGOD=/usr/bin/mongod",
            "--entrypoint",
            "/usr/local/bin/bun",
            image,
            "run",
            entrypoint,
        ],
        {
            env: { ...process.env, ULVIA_BENCH_CONTROL_SECRET: secret },
            stdout: Bun.file(join(directory, "stdout.log")),
            stderr: Bun.file(join(directory, "stderr.log")),
        },
    );
    const close = async () => {
        await docker(["rm", "-f", name]).catch(() => {});
        await child.exited;
        await docker(["network", "rm", network]).catch(() => {});
    };
    const deadline = Date.now() + 150_000;
    while (!(await Bun.file(join(directory, "ready.json")).exists())) {
        if (child.exitCode !== null || Date.now() > deadline) {
            await close();
            throw new Error(`Fixture failed: ${(await Bun.file(join(directory, "stderr.log")).text()).slice(-8000)}`);
        }
        await Bun.sleep(200);
    }
    const ip = await docker(["inspect", "--format", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}", name]);
    const port = (await docker(["port", name, "19001/tcp"])).split(":").at(-1);
    const control = async (body: Record<string, unknown>) => {
        const response = await fetch(`http://127.0.0.1:${port}`, {
            method: "POST",
            headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(120_000),
        });
        const value = await response.json();
        if (!response.ok) {
            throw new Error(JSON.stringify(value));
        }
        return value;
    };
    return { network, ip, control, close, node, bun };
}
export type Fixture = Awaited<ReturnType<typeof startFixture>>;

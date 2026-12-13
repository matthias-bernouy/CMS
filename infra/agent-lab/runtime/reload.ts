import { resolve, join } from "node:path";
const root = resolve(import.meta.dir, "../../../artifacts/agent-lab");
const state = await Bun.file(join(root, "conversations.json")).json();
const pid = Number(await Bun.file(join(root, "server.pid")).text());
if (!Number.isSafeInteger(pid) || pid <= 1) {
    throw new Error("Invalid lab server PID");
}
if (await Bun.file(`/proc/${pid}/cmdline`).exists()) {
    if (
        state.conversations.some((conversation: { runs: { state: string }[] }) =>
            conversation.runs.some((run) => run.state === "running"),
        )
    ) {
        throw new Error("An agent run is active; wait for completion before reloading");
    }
    const command = await Bun.file(`/proc/${pid}/cmdline`).text();
    if (!command.includes(resolve(import.meta.dir, "server.ts")) || !command.includes(join(root, "config.json"))) {
        throw new Error("Refusing to stop an unrelated process");
    }
    process.kill(pid, "SIGTERM");
    const deadline = Date.now() + 35000;
    while (await Bun.file(`/proc/${pid}/cmdline`).exists()) {
        if (Date.now() > deadline) {
            throw new Error("Lab server is still stopping");
        }
        await Bun.sleep(100);
    }
}
const child = Bun.spawn(["bun", "run", resolve(import.meta.dir, "start.ts")], { stdout: "inherit", stderr: "inherit" });
if (await child.exited) {
    throw new Error("Lab restart failed");
}

import { join, resolve } from "node:path";
import type { LabConfig } from "../backend/types";
const directory = resolve(import.meta.dir, "../../../artifacts/agent-lab");
const config = (await Bun.file(join(directory, "config.json")).json()) as LabConfig;
const pid = Number(await Bun.file(join(directory, "server.pid")).text());
if (Number.isSafeInteger(pid) && pid > 1) {
    try {
        const command = await Bun.file(`/proc/${pid}/cmdline`).text();
        if (
            command.includes(resolve(import.meta.dir, "server.ts")) &&
            command.includes(join(directory, "config.json"))
        ) {
            process.kill(pid, "SIGTERM");
            const deadline = Date.now() + 35000;
            while (await Bun.file(`/proc/${pid}/cmdline`).exists()) {
                if (Date.now() > deadline) {
                    throw new Error("Agent server is still stopping; retry stop before starting another server");
                }
                await Bun.sleep(100);
            }
        }
    } catch (error) {
        if (error instanceof Error && error.message.includes("still stopping")) {
            throw error;
        }
    }
}
for (const suffix of ["edge", "provider", "mongo"]) {
    const child = Bun.spawn(["docker", "stop", `${config.network}-agent-${suffix}`], {
        stdout: "ignore",
        stderr: "inherit",
    });
    await child.exited;
}
console.log("Agent lab stopped. CMS data and conversations are retained.");

import { resolve, join } from "node:path";
const root = resolve(import.meta.dir, "../../../artifacts/agent-system");
for (const name of ["provider", "proxy"]) {
    const pid = Number(await Bun.file(join(root, `${name}.pid`)).text());
    if (!Number.isSafeInteger(pid) || pid <= 1) {
        throw new Error("Invalid runtime PID");
    }
    const path = `/proc/${pid}/cmdline`;
    if (!(await Bun.file(path).exists())) {
        continue;
    }
    const cmd = await Bun.file(path).text(),
        cwd = await Bun.file(`/proc/${pid}/environ`).arrayBuffer();
    // Match only the independently configured system runtime, never the older lab.
    const environment = Buffer.from(cwd).toString("utf8");
    if (
        name === "provider"
            ? !cmd.includes("ulvia-provider-server/src/index.ts") ||
              !environment.includes(`CMS_FILES_DIR=${root}/files\0`)
            : !cmd.includes(join(import.meta.dir, "proxy.ts"))
    ) {
        throw new Error("Refusing to stop another runtime");
    }
    process.kill(pid, "SIGTERM");
    const until = Date.now() + 330000;
    while (await Bun.file(path).exists()) {
        if (Date.now() > until) {
            throw new Error("Runtime has not stopped");
        }
        await Bun.sleep(100);
    }
}
const start = Bun.spawn([process.execPath, "--no-macros", join(import.meta.dir, "start.ts")], {
    stdout: "inherit",
    stderr: "inherit",
});
if (await start.exited) {
    throw new Error("Native CMS restart failed");
}

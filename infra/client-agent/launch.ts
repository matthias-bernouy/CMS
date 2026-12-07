import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

// Persistent controller: validate before measuring, avoiding concurrent verification load.
process.umask(0o077);
const root = resolve(import.meta.dir, "../..");
const output = resolve(
    Bun.argv[2] ?? `artifacts/client-agent/campaign-${new Date().toISOString().replaceAll(":", "-")}`,
);
await mkdir(output, { recursive: true, mode: 0o700 });
await writeFile(join(output, ".launch-lock"), String(process.pid), { flag: "wx", mode: 0o600 });
const benchmarkOptions = Bun.argv.slice(3);
const status = async (state: string, extra: Record<string, unknown> = {}) =>
    writeFile(
        join(output, "job.json"),
        JSON.stringify(
            {
                state,
                pid: process.pid,
                benchmarkOptions,
                billing: "Existing ChatGPT-managed Codex access; model and actual usage recorded in trial manifest",
                updatedAt: new Date().toISOString(),
                ...extra,
            },
            null,
            2,
        ) + "\n",
    );
await status("validating");
const validation = Bun.spawn(["bun", "run", "verify"], {
    cwd: root,
    stdout: Bun.file(join(output, "verify.log")),
    stderr: Bun.file(join(output, "verify-errors.log")),
});
const validationExit = await validation.exited;
if (validationExit !== 0) {
    await status("validation_failed", { exitCode: validationExit });
    process.exitCode = 1;
} else {
    await status("benchmarking", { progress: join(output, "trials/progress.json") });
    const benchmark = Bun.spawn(
        ["bun", "run", "infra/client-agent/run.ts", `--output=${join(output, "trials")}`, ...benchmarkOptions],
        {
            cwd: root,
            stdout: Bun.file(join(output, "benchmark.log")),
            stderr: Bun.file(join(output, "benchmark-errors.log")),
        },
    );
    const exitCode = await benchmark.exited;
    await status(exitCode === 0 ? "complete" : "interrupted", {
        exitCode,
        summary: join(output, "trials/summary.json"),
    });
    process.exitCode = exitCode;
}

import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
process.umask(0o077);
const root = resolve(import.meta.dir, "../../..");
const output = resolve(Bun.argv[2]!);
await mkdir(output, { recursive: true, mode: 0o700 });
await writeFile(join(output, ".lock"), String(process.pid), { flag: "wx", mode: 0o600 });
const common = ["--model=gpt-6-luna", "--reasoning=medium", "--repetitions=1", "--command-limit=350"];
const steps = [
    { name: "mechanical", args: ["run", "infra/client-agent/workflows/selftest.ts", join(output, "mechanical")] },
    { name: "verify", args: ["run", "verify"] },
    {
        name: "topics",
        args: [
            "run",
            "infra/client-agent/run.ts",
            ...common,
            `--output=${join(output, "topics")}`,
            "--missions=seo-audit,conditional,files-audit,collections-audit,cross-guides",
        ],
    },
    {
        name: "bulk5",
        args: [
            "run",
            "infra/client-agent/run.ts",
            ...common,
            `--output=${join(output, "bulk5")}`,
            "--missions=bulk",
            "--records=5",
            "--variants=sdk,mcp,mcp-code",
        ],
    },
    {
        name: "bulk50",
        args: [
            "run",
            "infra/client-agent/run.ts",
            ...common,
            `--output=${join(output, "bulk50")}`,
            "--missions=bulk",
            "--records=50",
            "--variants=mcp-code,sdk,mcp",
        ],
    },
];
for (const [index, step] of steps.entries()) {
    await writeFile(
        join(output, "job.json"),
        JSON.stringify(
            {
                state: "running",
                step: step.name,
                stepNumber: index + 1,
                totalSteps: steps.length,
                pid: process.pid,
                updatedAt: new Date().toISOString(),
            },
            null,
            2,
        ),
    );
    const child = Bun.spawn([process.execPath, ...step.args], {
        cwd: root,
        stdout: Bun.file(join(output, `${step.name}.log`)),
        stderr: Bun.file(join(output, `${step.name}-errors.log`)),
    });
    const exitCode = await child.exited;
    if (exitCode !== 0) {
        await writeFile(
            join(output, "job.json"),
            JSON.stringify(
                { state: "interrupted", step: step.name, exitCode, updatedAt: new Date().toISOString() },
                null,
                2,
            ),
        );
        process.exitCode = exitCode;
        break;
    }
    if (index === steps.length - 1) {
        await writeFile(
            join(output, "job.json"),
            JSON.stringify(
                { state: "complete", completedSteps: steps.length, exitCode: 0, updatedAt: new Date().toISOString() },
                null,
                2,
            ),
        );
    }
}

import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
process.umask(0o077);
const root = resolve(import.meta.dir, "../..");
const output = resolve(Bun.argv[2] ?? "artifacts/client-agent/iterations/validation-v4");
await mkdir(output, { recursive: true, mode: 0o700 });
await writeFile(join(output, ".lock"), String(process.pid), { flag: "wx", mode: 0o600 });
const fullSteps = [
    { name: "mechanical", args: ["run", "infra/client-agent/fixtureSelftest.ts", join(output, "mechanical")] },
    {
        name: "mechanical-scale",
        args: ["run", "infra/client-agent/fixtureSelftest.ts", join(output, "mechanical-scale"), "--scale"],
    },
    { name: "novel", args: ["run", "infra/client-agent/novel/run.ts", join(output, "novel")] },
    {
        name: "repeat",
        args: [
            "run",
            "infra/client-agent/run.ts",
            `--output=${join(output, "repeat")}`,
            "--model=gpt-6-luna",
            "--reasoning=medium",
            "--repetitions=1",
            "--variants=mcp,sdk",
        ],
    },
    {
        name: "sdk-original",
        args: [
            "run",
            "infra/client-agent/run.ts",
            `--output=${join(output, "sdk-original")}`,
            "--model=gpt-6-luna",
            "--reasoning=medium",
            "--repetitions=1",
            "--variants=sdk",
            "--missions=read,aggregate,bulk",
            "--sdk-package=artifacts/client-sdk/baseline-experiment-1",
        ],
    },
    {
        name: "clarification",
        args: [
            "run",
            "infra/client-agent/run.ts",
            `--output=${join(output, "clarification")}`,
            "--model=gpt-6-luna",
            "--reasoning=medium",
            "--repetitions=1",
            "--variants=mcp-code",
            "--missions=edit,bulk,conflict",
        ],
    },
    {
        name: "scale",
        args: [
            "run",
            "infra/client-agent/run.ts",
            `--output=${join(output, "scale")}`,
            "--model=gpt-6-luna",
            "--reasoning=medium",
            "--repetitions=1",
            "--records=1000",
            "--batch-size=100",
            "--missions=aggregate",
        ],
    },
    { name: "continuation", args: ["run", "infra/client-agent/continuation/run.ts", join(output, "continuation")] },
    { name: "verify", args: ["run", "verify"] },
];
const steps = Bun.argv.includes("--finish")
    ? [
          {
              name: "package-preflight",
              args: ["run", "infra/client-agent/runner/sandbox/preflight.ts", join(output, "package-preflight")],
          },
          {
              name: "sdk-original-corrected",
              args: [
                  "run",
                  "infra/client-agent/run.ts",
                  `--output=${join(output, "sdk-original-corrected")}`,
                  "--model=gpt-6-luna",
                  "--reasoning=medium",
                  "--repetitions=1",
                  "--variants=sdk",
                  "--missions=read,aggregate,bulk",
                  "--sdk-package=artifacts/client-sdk/baseline-experiment-1",
              ],
          },
          { name: "verify", args: ["run", "verify"] },
      ]
    : fullSteps;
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
                {
                    state: "interrupted",
                    step: step.name,
                    exitCode,
                    pid: process.pid,
                    updatedAt: new Date().toISOString(),
                },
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

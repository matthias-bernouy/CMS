import { mkdir, writeFile, appendFile, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { startFixture, root } from "../runner/docker";
import { runTrial } from "../runner/trial";
import { missionNames } from "../fixture/missions";
import type { MissionName } from "../fixture/missions";
import { clientProvenance, codexVersion, publishedCreditRates, rateSource } from "../runner/provenance";
import { sourceProvenance } from "../../../tests/performance/harness/measurements/provenance";
process.umask(0o077);
const output = resolve(Bun.argv[2]!);
const plan = JSON.parse(await readFile(resolve(Bun.argv[3]!), "utf8")) as {
    stages: { name: string; variant?: "sdk" | "mcp"; sdkPackage?: string }[];
    cases: { name: MissionName; records?: number }[];
    repetitions: number;
};
if (
    !Array.isArray(plan.stages) ||
    plan.stages.length < 2 ||
    plan.stages.length > 6 ||
    new Set(plan.stages.map((s) => s.name)).size !== plan.stages.length ||
    plan.stages.some(
        (s) =>
            !/^[a-z][a-z0-9-]{0,15}$/u.test(s.name) ||
            (s.variant !== undefined && !["sdk", "mcp"].includes(s.variant)) ||
            (s.variant === "mcp"
                ? s.sdkPackage !== undefined
                : typeof s.sdkPackage !== "string" || !s.sdkPackage.trim()),
    ) ||
    !Array.isArray(plan.cases) ||
    plan.cases.length < 1 ||
    plan.cases.length > 10 ||
    plan.cases.some(
        (c) =>
            !missionNames.includes(c.name) ||
            (c.records !== undefined &&
                (!Number.isSafeInteger(c.records) || c.records < 1 || c.records > 100 || c.name !== "bulk")),
    ) ||
    ![1, 2, 3].includes(plan.repetitions)
) {
    throw new Error("Invalid optimization plan; no model call started");
}
const stages = await Promise.all(
    plan.stages.map(async (stage) => ({
        ...stage,
        variant: stage.variant ?? "sdk",
        sdkPackage: stage.sdkPackage ? resolve(stage.sdkPackage) : undefined,
        package: stage.sdkPackage ? await clientProvenance(resolve(stage.sdkPackage)) : null,
    })),
);
await mkdir(output, { recursive: true, mode: 0o700 });
await writeFile(join(output, ".lock"), String(process.pid), { flag: "wx", mode: 0o600 });
const settings = { model: "gpt-6-luna", reasoning: "medium", commandLimit: 350 };
const total = stages.length * plan.cases.length * plan.repetitions;
await writeFile(
    join(output, "manifest.json"),
    JSON.stringify(
        {
            ...plan,
            stages,
            ...settings,
            total,
            codexVersion: await codexVersion(),
            rates: publishedCreditRates(settings.model),
            rateSource,
            source: await sourceProvenance(root),
            protocol: stages.some((stage) => stage.variant === "mcp")
                ? "matched-integration-panel/v1"
                : "sdk-component-ablation/v1",
            limits: "300s trial;350 agent tools;400 native requests",
            scope: "Named integrations on one native CMS; warm packages, fresh model/worker per attempt; preparation/scoring excluded; cache observed not controlled",
        },
        null,
        2,
    ),
);
const fixture = await startFixture(join(output, "fixture"));
const rows: Record<string, any>[] = [];
const status = async (state: string) =>
    writeFile(
        join(output, "progress.json"),
        JSON.stringify(
            {
                state,
                completed: rows.length,
                total,
                last: rows.at(-1)
                    ? { stage: rows.at(-1)!.stage, case: rows.at(-1)!.case, passed: rows.at(-1)!.score.passed }
                    : null,
                updatedAt: new Date().toISOString(),
            },
            null,
            2,
        ),
    );
try {
    await status("running");
    for (let repetition = 0; repetition < plan.repetitions; repetition++) {
        for (const [index, task] of plan.cases.entries()) {
            const offset = (index + repetition) % stages.length;
            const order = [...stages.slice(offset), ...stages.slice(0, offset)];
            for (const stage of order) {
                const caseName = task.name === "bulk" ? `bulk${task.records ?? 8}` : task.name;
                const label = `r${repetition + 1}-${caseName}-${stage.name}`;
                const directory = join(output, label);
                await mkdir(directory, { mode: 0o700 });
                const connection = await fixture.control({
                    command: "prepare",
                    name: task.name,
                    records: task.records,
                    label,
                });
                try {
                    if (stage.sdkPackage) {
                        const current = await clientProvenance(stage.sdkPackage);
                        if (current.version !== stage.package?.version || current.digest !== stage.package?.digest) {
                            throw new Error("SDK package changed after manifest creation; no model call started");
                        }
                    }
                    const trial = await runTrial(fixture, directory, stage.variant, connection, {
                        ...settings,
                        sdkPackage: stage.sdkPackage,
                    });
                    const score = await fixture.control({ command: "score", answer: trial.answer });
                    const row = {
                        stage: stage.name,
                        variant: stage.variant,
                        case: caseName,
                        repetition: repetition + 1,
                        label,
                        ...trial,
                        score,
                    };
                    rows.push(row);
                    await appendFile(join(output, "results.jsonl"), JSON.stringify(row) + "\n");
                    await status("running");
                    console.log(
                        JSON.stringify({
                            completed: rows.length,
                            total,
                            stage: stage.name,
                            case: caseName,
                            passed: score.passed,
                            durationMs: trial.durationMs,
                            usage: trial.usage,
                        }),
                    );
                    if ((!trial.usage && !trial.stopped) || trial.errors.length) {
                        await status("provider_or_runner_failure");
                        throw new Error("Provider/runner failure retained; no automatic retry");
                    }
                } finally {
                    await fixture.control({ command: "clear" });
                }
            }
        }
    }
    await status("complete");
} finally {
    await fixture.close();
}

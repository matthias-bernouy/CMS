import { readPlan } from "./runner/plan";
import { clientProvenance, publishedCreditRates, rateSource, codexVersion } from "./runner/provenance";
import { summarizeTrials } from "./summary";
import type { TrialRow } from "./summary";
import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { join } from "node:path";
import { startFixture, root } from "./runner/docker";
import { runTrial } from "./runner/trial";
import { sourceProvenance } from "../../tests/performance/harness/measurements/provenance";

process.umask(0o077);
const { output, sdkPackage, model, reasoning, repetitions, records, batchSize, missions, variants, commandLimit } =
    readPlan(Bun.argv.slice(2));
await mkdir(output, { recursive: true, mode: 0o700 });
await writeFile(join(output, ".lock"), String(process.pid), { flag: "wx", mode: 0o600 });
const rates = publishedCreditRates(model);
const plan = {
    sdkPackage: await clientProvenance(sdkPackage),
    estimatedCreditRates: rates,
    rateSource,
    model,
    codexVersion: await codexVersion(),
    bunVersion: Bun.version,
    integrationProtocol: "multi-workflow-observed-waves/v5",
    reasoning,
    repetitions,
    records,
    batchSize,
    missions,
    variants,
    trials: repetitions * missions.length * variants.length,
    source: await sourceProvenance(root),
    startedAt: new Date().toISOString(),
    limits: { trialTimeoutMs: 300000, commands: commandLimit },
    billing: "ChatGPT-managed Codex usage; no monetary invoice is inferred",
    limitations: [
        "Warm installed client; installation timing is excluded.",
        "Shared native CMS with task-owned Page workloads reset between trials, not a fresh database for every trial.",
        "Cache usage is observed, not controlled; inference-request count is not exposed by the collected JSONL stream.",
        "Code Mode variant is the benchmark's explicit search/execute adapter over existing MCP tools, not an experimental Codex feature.",
        "Both MCP variants forward actual admitted operations to the same native HTTP Gateway as the SDK; OAuth handshake performance is excluded.",
    ],
    integration:
        "Actual Ulvia MCP projection forwards to the same admitted native HTTP backend as the SDK. Generic sandbox execution is transported over MCP in all variants; SDK has no Ulvia capability tools.",
};
await writeFile(join(output, "manifest.json"), JSON.stringify(plan, null, 2) + "\n");
const fixture = await startFixture(join(output, "fixture"));
const rows: TrialRow[] = [];
let interrupted = false;
const status = async (state: string) => {
    await writeFile(
        join(output, "progress.json"),
        JSON.stringify(
            {
                state,
                completed: rows.length,
                total: plan.trials,
                updatedAt: new Date().toISOString(),
                last: rows.at(-1)
                    ? {
                          mission: rows.at(-1)!.mission,
                          variant: rows.at(-1)!.variant,
                          passed: rows.at(-1)!.score?.passed,
                      }
                    : null,
            },
            null,
            2,
        ) + "\n",
    );
};
process.on("SIGTERM", () => {
    interrupted = true;
});
try {
    await status("running");
    for (let repetition = 0; repetition < repetitions; repetition++) {
        for (const [index, mission] of missions.entries()) {
            const order = [
                ...variants.slice((index + repetition) % variants.length),
                ...variants.slice(0, (index + repetition) % variants.length),
            ];
            for (const variant of order) {
                if (interrupted) {
                    break;
                }
                const label = `r${repetition + 1}-${mission}-${variant}`;
                const directory = join(output, label);
                await mkdir(directory, { mode: 0o700 });
                const connection = await fixture.control({
                    command: "prepare",
                    name: mission,
                    label,
                    records,
                    batchSize,
                });
                try {
                    const trial = await runTrial(fixture, directory, variant, connection, {
                        model,
                        reasoning,
                        sdkPackage,
                        commandLimit,
                    });
                    const score = await fixture.control({ command: "score", answer: trial.answer });
                    const row = { label, mission, variant, repetition: repetition + 1, ...trial, score };
                    rows.push(row);
                    await appendFile(join(output, "results.jsonl"), JSON.stringify(row) + "\n");
                    console.log(
                        JSON.stringify({
                            trial: rows.length,
                            total: plan.trials,
                            label,
                            passed: score.passed,
                            durationMs: Math.round(trial.durationMs),
                            usage: trial.usage,
                        }),
                    );
                    if ((!trial.usage && !trial.stopped) || trial.errors.length) {
                        interrupted = true;
                        await status("provider_or_runner_failure");
                    }
                } finally {
                    await fixture.control({ command: "clear" });
                }
                await status(interrupted ? "interrupted" : "running");
            }
            if (interrupted) {
                break;
            }
        }
        if (interrupted) {
            break;
        }
    }
    const summary = summarizeTrials(plan, rows, variants);
    await writeFile(join(output, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
    await status(summary.complete ? "complete" : "interrupted");
    process.exitCode = summary.complete ? 0 : 1;
} finally {
    await fixture.close();
}

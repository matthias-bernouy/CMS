import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { startFixture, root } from "../runner/docker";
import { runTrial } from "../runner/trial";
import type { Variant } from "../runner/types";
import { summarizeTrials } from "../summary";
import type { TrialRow } from "../summary";
import { clientProvenance, publishedCreditRates, rateSource, codexVersion } from "../runner/provenance";
import { sourceProvenance } from "../../../tests/performance/harness/measurements/provenance";

process.umask(0o077);
const output = resolve(Bun.argv[2] ?? "artifacts/client-agent/iterations/novel-luna");
await mkdir(output, { recursive: true, mode: 0o700 });
await writeFile(join(output, ".lock"), String(process.pid), { flag: "wx", mode: 0o600 });
const settings = { model: "gpt-6-luna", reasoning: "medium" };
const variants: Variant[] = ["mcp", "mcp-code", "sdk"];
const plan = {
    ...settings,
    trials: 6,
    repetitions: 2,
    variants,
    integrationProtocol: "random-admitted-contract/v1",
    sdkPackage: await clientProvenance(),
    codexVersion: await codexVersion(),
    estimatedCreditRates: publishedCreditRates(settings.model),
    rateSource,
    source: await sourceProvenance(root),
    startedAt: new Date().toISOString(),
    limitations: [
        "Real contract admission, PAT, Gateway and generic client; Provider transport is an in-memory echo fixture, not a native CMS workload.",
        "A one-capability integration tests unknown-schema discovery, not the economics of a large catalogue.",
    ],
};
await writeFile(join(output, "manifest.json"), JSON.stringify(plan, null, 2));
const fixture = await startFixture(join(output, "fixture"), "infra/client-agent/novel/host.ts");
const rows: TrialRow[] = [];
try {
    for (let repetition = 0; repetition < 2; repetition++) {
        const order = [...variants.slice(repetition), ...variants.slice(0, repetition)];
        for (const variant of order) {
            const label = `r${repetition + 1}-novel-${variant}`;
            const directory = join(output, label);
            await mkdir(directory, { mode: 0o700 });
            const connection = await fixture.control({ command: "prepare" });
            const trial = await runTrial(fixture, directory, variant, connection, settings);
            const score = await fixture.control({ command: "score", answer: trial.answer });
            rows.push({ variant, mission: "novel", ...trial, score });
            await appendFile(
                join(output, "results.jsonl"),
                JSON.stringify({ label, repetition: repetition + 1, mission: "novel", variant, ...trial, score }) +
                    "\n",
            );
            await fixture.control({ command: "clear" });
            console.log(
                JSON.stringify({ label, passed: score.passed, durationMs: trial.durationMs, usage: trial.usage }),
            );
            await writeFile(
                join(output, "progress.json"),
                JSON.stringify({
                    state: rows.length === plan.trials ? "complete" : "running",
                    completed: rows.length,
                    total: plan.trials,
                }),
            );
            if (!trial.usage || trial.errors.length || trial.stopped) {
                throw new Error("Novel run interrupted; raw attempt retained");
            }
        }
    }
    await writeFile(join(output, "summary.json"), JSON.stringify(summarizeTrials(plan, rows, variants), null, 2));
} finally {
    await fixture.close();
}

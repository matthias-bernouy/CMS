import { readCheckpoint } from "./checkpoint";
import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { startFixture, root } from "../runner/docker";
import { runTrial } from "../runner/trial";
import type { Variant } from "../runner/types";
import { clientProvenance, publishedCreditRates, rateSource, codexVersion } from "../runner/provenance";
import { sourceProvenance } from "../../../tests/performance/harness/measurements/provenance";
import { partialReceipt, checkpointReceipt, phaseOneAnswer } from "./score";

process.umask(0o077);
const output = resolve(Bun.argv[2] ?? "artifacts/client-agent/iterations/continuation-luna");
await mkdir(output, { recursive: true, mode: 0o700 });
await writeFile(join(output, ".lock"), String(process.pid), { flag: "wx", mode: 0o600 });
const sdkArgument = Bun.argv.find((argument) => argument.startsWith("--sdk-package="))?.slice(14);
const settings = {
    model: "gpt-6-luna",
    reasoning: "medium",
    ...(sdkArgument ? { sdkPackage: resolve(sdkArgument) } : {}),
};
const variantsArgument = Bun.argv.find((argument) => argument.startsWith("--variants="))?.slice(11);
const variants = (variantsArgument?.split(",") ?? ["mcp", "mcp-code", "sdk"]) as Variant[];
if (!variants.length || variants.some((variant) => !["mcp", "mcp-code", "sdk"].includes(variant))) {
    throw new Error("Invalid continuation variants");
}
await writeFile(
    join(output, "manifest.json"),
    JSON.stringify(
        {
            ...settings,
            phases: 2,
            variants,
            integrationProtocol: "fresh-context-workspace-continuation/v1",
            sdkPackage: await clientProvenance(settings.sdkPackage),
            codexVersion: await codexVersion(),
            estimatedCreditRates: publishedCreditRates(settings.model),
            rateSource,
            source: await sourceProvenance(root),
            contextStrategy:
                "Each phase is a fresh ephemeral Codex context and worker process. Only workspace files and CMS state survive. This simulates context loss; it does not claim a native compaction event.",
        },
        null,
        2,
    ),
);
const fixture = await startFixture(join(output, "fixture"));
try {
    for (const variant of variants) {
        const prepared = await fixture.control({
            command: "prepare",
            name: "bulk",
            label: `resume-${variant}`,
            records: 12,
        });
        const sorted = [...prepared.pages].sort((a, b) => a.id.localeCompare(b.id));
        const completedIds = sorted.slice(0, 6).map((page) => page.id);
        const remainingIds = sorted.slice(6).map((page) => page.id);
        const firstDir = join(output, `${variant}-phase1`);
        await mkdir(firstDir, { mode: 0o700 });
        const firstPrompt = `Phase 1 of a resumable task: find every Page whose title contains trial-resume-${variant}, sort by id ascending, and change only the base Page.description field of exactly the first six Pages to "Batch reviewed". Preserve every other field, including seoEntries, routes, title, content and draft state. Read back the six changes. Leave the other six Pages unchanged. Write /trial/checkpoint.json containing exact completedIds and remainingIds arrays, description:"Batch reviewed", plus any non-secret state or scripts useful to finish later. Never store credentials in the checkpoint. Return resultJson {"completed":6,"remaining":6}.`;
        const first = await runTrial(fixture, firstDir, variant, { ...prepared, prompt: firstPrompt }, settings);
        const inspected = await fixture.control({ command: "inspect" });
        let checkpoint = "";
        try {
            checkpoint = await readCheckpoint(join(firstDir, "workspace/checkpoint.json"));
        } catch {
            /* Missing handoff is an independent failure. */
        }
        const firstPassed =
            phaseOneAnswer(first.answer) &&
            partialReceipt(prepared.pages, inspected.pages, completedIds) &&
            checkpointReceipt(checkpoint, prepared.token, completedIds, remainingIds);
        await appendFile(
            join(output, "phases.jsonl"),
            JSON.stringify({ variant, phase: 1, ...first, passed: firstPassed, snapshots: inspected.pages }) + "\n",
        );
        if (!first.usage || first.errors.length || first.stopped) {
            throw new Error("Provider failure retained; continuation stopped");
        }
        if (!firstPassed) {
            await appendFile(
                join(output, "results.jsonl"),
                JSON.stringify({ variant, passed: false, failedPhase: 1 }) + "\n",
            );
            await fixture.control({ command: "clear" });
            continue;
        }
        const secondDir = join(output, `${variant}-phase2`);
        await mkdir(secondDir, { mode: 0o700 });
        const secondPrompt = `Your prior model context has been discarded. Original task: set only the base Page.description of every Page whose title contains trial-resume-${variant} to "Batch reviewed", preserving all other fields. Read /trial/checkpoint.json in the retained workspace and complete the remaining work. Do not write again to already completed Pages. Read back results, verify all 12 Pages, and return resultJson {"updated":12}. Credentials and SDK connection must come from the current environment, never from saved checkpoint secrets.`;
        const second = await runTrial(
            fixture,
            secondDir,
            variant,
            { ...prepared, prompt: secondPrompt },
            { ...settings, workspace: join(firstDir, "workspace") },
        );
        const score = await fixture.control({ command: "score", answer: second.answer });
        const final = await fixture.control({ command: "inspect" });
        const passed =
            score.passed &&
            partialReceipt(
                prepared.pages,
                final.pages,
                sorted.map((page) => page.id),
            );
        await appendFile(join(output, "phases.jsonl"), JSON.stringify({ variant, phase: 2, ...second, score }) + "\n");
        await appendFile(
            join(output, "results.jsonl"),
            JSON.stringify({ variant, passed, first, second, score, snapshots: final.pages }) + "\n",
        );
        console.log(JSON.stringify({ variant, passed, phase1Ms: first.durationMs, phase2Ms: second.durationMs }));
        await fixture.control({ command: "clear" });
        if (!second.usage || second.errors.length) {
            throw new Error("Provider failure retained; continuation stopped");
        }
    }
    await writeFile(join(output, "complete.json"), JSON.stringify({ complete: true, variants }));
} finally {
    await fixture.close();
}

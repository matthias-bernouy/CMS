import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { startFixture, root } from "../docker";
import { prepareEnvironment } from "./setup";
import { verifyWorkerPackage } from "./package";

process.umask(0o077);
const output = resolve(Bun.argv[2] ?? "artifacts/client-agent/iterations/package-preflight");
await mkdir(output, { recursive: true, mode: 0o700 });
const fixture = await startFixture(join(output, "fixture"), "infra/client-agent/novel/host.ts");
const baseline = join(root, "artifacts/client-sdk/baseline-experiment-1");
const rows = [];
try {
    for (const [label, sdkPackage, version] of [
        ["default", undefined, "1.0.0-experiment.3"],
        ["original", baseline, "1.0.0-experiment.1"],
    ] as const) {
        const directory = join(output, label);
        await mkdir(directory, { mode: 0o700 });
        const connection = await fixture.control({ command: "prepare" });
        const environment = await prepareEnvironment(fixture, directory, "sdk", connection, {
            model: "unused",
            reasoning: "medium",
            sdkPackage,
        });
        try {
            if (environment.runtimePackage?.version !== version) {
                throw new Error("Wrong worker package version");
            }
            rows.push({ label, ...environment.runtimePackage });
            if (label === "default") {
                const negative = join(output, "mismatch");
                await mkdir(negative, { mode: 0o700 });
                let refused = false;
                try {
                    await verifyWorkerPackage(environment.worker, negative, baseline);
                } catch (error) {
                    refused = error instanceof Error && error.message.includes("does not match");
                }
                if (!refused) {
                    throw new Error("A mislabeled package was not refused");
                }
                rows.push({ mismatchedPackageRefused: true });
            }
        } finally {
            await environment.cleanup();
        }
        await fixture.control({ command: "clear" });
    }
    await writeFile(join(output, "results.json"), JSON.stringify({ passed: true, modelCalls: 0, rows }, null, 2));
    console.log(JSON.stringify({ passed: true, modelCalls: 0, rows }));
} finally {
    await fixture.close();
}

import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { UlviaClient } from "@bernouy/ulvia-client";
import { startFixture } from "../runner/docker";
import { workflowNames } from "./prepare";
import { solveWorkflow } from "./solve";
process.umask(0o077);
const output = resolve(Bun.argv[2]!);
await mkdir(output, { recursive: true, mode: 0o700 });
const fixture = await startFixture(join(output, "fixture"));
const results = [];
try {
    for (const name of workflowNames) {
        const label = `self-${name}`;
        const prepared = await fixture.control({ command: "prepare", name, label });
        const client = new UlviaClient({
            origin: prepared.origin,
            token: () => prepared.token,
            fetch: ((url, init) => {
                const source = new URL(String(url));
                return fetch(`http://${fixture.ip}:19000${source.pathname}${source.search}`, init);
            }) as typeof fetch,
        });
        const result = await solveWorkflow(client, name, `trial-${label}`);
        const score = await fixture.control({
            command: "score",
            answer: { status: "completed", resultJson: JSON.stringify(result) },
        });
        results.push({ name, result, ...score });
        await writeFile(join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
        console.log(JSON.stringify({ name, passed: score.passed, failures: score.failures }));
        if (!score.passed) {
            throw new Error(`Mechanical workload failed: ${name}`);
        }
        await fixture.control({ command: "clear" });
    }
} finally {
    await fixture.close();
}

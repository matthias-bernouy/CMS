import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { expect } from "bun:test";
import { instanceContainers, docker } from "../../../../../integration/instance/containers";
import { connectClient } from "../../../../../integration/instance/client";
import { invoke } from "../../../../../integration/instance/documentation/scenarios/client";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { buildReports, collectionId, digest, fullBuildInput, restoreHistory } from "./fixture";

const [provider, edge, directory, output, memory = "2"] = Bun.argv.slice(2);
const providerMemoryGiB = Number(memory);
if (![2, 4].includes(providerMemoryGiB)) {
    throw new Error("Provider memory must be 2 or 4 GiB");
}
if (!provider || !edge || !directory || !output) {
    throw new Error(
        "Usage: sdk.ts <provider-image> <edge-image> <input-directory> <report-json> [provider-memory-gib]",
    );
}
const source = await fullBuildInput(resolve(directory));
const report: Record<string, unknown> = {
    startedAt: new Date().toISOString(),
    provider,
    edge,
    expectedDigest: source.expectedDigest,
    sourceDigest: digest(source.sourceJson),
    historyReleases: 198,
};
console.info("[full-build-sdk] starting disposable deployment");
report.providerMemoryGiB = providerMemoryGiB;
report.providerCpus = 2;
const stack = await instanceContainers(
    { provider, edge },
    undefined,
    resolve(import.meta.dir, "preload.ts"),
    undefined,
    {
        provider: { cpus: 2, memoryBytes: providerMemoryGiB * 1024 ** 3 },
        edge: { cpus: 1, memoryBytes: 1073741824 },
        mongo: { cpus: 2, memoryBytes: 4294967296 },
    },
);
let connection: Awaited<ReturnType<typeof connectClient>> | undefined;
try {
    connection = await connectClient(stack.cmsUrl, stack.administrator);
    const authoring = (capability: string, input: Record<string, unknown> = {}) =>
        connection!.call("ulvia/cms.authoring", capability, input);
    await authoring("configure-connection", { token: stack.repository.pat.token });
    await authoring("claim-namespace", { namespace: "cyaxis-agency" });
    const installed = await connection.call("ulvia/cms.installations", "list-collection-installations");
    await restoreHistory(stack.providerName, source.history);
    console.info("[full-build-sdk] preparing the exact editable sources with the complete history available");
    const allStarted = performance.now();
    const prepared = await authoring("prepare-collection", { sourceJson: source.sourceJson });
    report.preparationMs = performance.now() - allStarted;
    report.preparationDiagnosticCodes = (prepared.diagnostics ?? []).map((value: { code: string }) => value.code);
    expect(prepared.valid).toBe(true);
    expect(prepared.digest).toBe(source.expectedDigest);
    const input = { preparationId: prepared.preparationId, expectedDigest: prepared.digest };
    console.info("[full-build-sdk] publishing through the durable operation and following its status");
    const publicationStarted = performance.now();
    const accepted = await invoke(
        connection,
        "ulvia/cms.authoring",
        "publish-collection-operation",
        input,
        crypto.randomUUID(),
    );
    expect(accepted.kind).toBe("success");
    if (accepted.kind !== "success") {
        throw accepted.error;
    }
    const { operationId } = accepted.output;
    report.operationAcknowledgementMs = performance.now() - publicationStarted;
    let completed = false;
    const polls: { durationMs: number; status: string }[] = [];
    for (let attempt = 0; attempt < 180; attempt++) {
        const started = performance.now();
        const state = await authoring("get-publication-operation", { ...input, operationId });
        polls.push({ durationMs: performance.now() - started, status: state.status });
        if (["failed", "succeeded"].includes(state.status)) {
            report.operationErrorCode = state.errorCode;
            expect(state.status).toBe("succeeded");
            expect(state.result.digest).toBe(source.expectedDigest);
            completed = true;
            break;
        }
        await Bun.sleep(500);
    }
    expect(completed).toBe(true);
    report.publicationMs = performance.now() - publicationStarted;
    report.prepareAndPublishMs = performance.now() - allStarted;
    report.polls = polls;
    report.builds = await buildReports(stack.providerName);
    const retained = await authoring("get-collection-sources", {
        namespace: "cyaxis-agency",
        collectionId,
        version: "0.2.0",
    });
    expect(retained.releaseDigest).toBe(source.expectedDigest);
    expect(digest(canonicalizeIJson(JSON.parse(retained.sourceJson)))).toBe(
        digest(canonicalizeIJson(JSON.parse(source.sourceJson))),
    );
    report.sourcesPreserved = true;
    const retryStarted = performance.now();
    expect((await authoring("publish-collection", input)).added).toBe(false);
    report.exactReceiptRetryMs = performance.now() - retryStarted;
    expect((await buildReports(stack.providerName)).length).toBe((report.builds as unknown[]).length);
    const after = await connection.call("ulvia/cms.installations", "list-collection-installations");
    expect(digest(canonicalizeIJson(after))).toBe(digest(canonicalizeIJson(installed)));
    report.installationsUnchanged = true;
    report.status = "passed";
} finally {
    report.finishedAt = new Date().toISOString();
    const state = await docker(["inspect", "--format", "{{json .State}}", stack.providerName], true);
    report.providerState = state.code === 0 ? JSON.parse(state.stdout) : null;
    if (report.providerState && (report.providerState as { Running: boolean }).Running) {
        report.cgroupMemory = (
            await docker(
                ["exec", stack.providerName, "sh", "-c", "cat /sys/fs/cgroup/memory.peak /sys/fs/cgroup/memory.events"],
                true,
            )
        ).stdout;
    }
    await mkdir(dirname(resolve(output)), { recursive: true });
    await writeFile(resolve(output), JSON.stringify(report, null, 2));
    await connection?.browser.close();
    await stack.close();
    console.log(
        JSON.stringify({
            report: resolve(output),
            status: report.status,
            preparationMs: report.preparationMs,
            publicationMs: report.publicationMs,
        }),
    );
}

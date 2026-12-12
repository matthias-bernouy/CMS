import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { expect } from "bun:test";
import { instanceContainers, docker } from "../../../../../integration/instance/containers";
import { RepositoryNamespaceClient } from "@bernouy/repository/repository/namespaces";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { buildReports, collectionId, digest, fullBuildInput, restoreHistory } from "./fixture";

const [provider, edge, directory, output, memory = "2"] = Bun.argv.slice(2);
const providerMemoryGiB = Number(memory);
if (![2, 4].includes(providerMemoryGiB)) {
    throw new Error("Provider memory must be 2 or 4 GiB");
}
if (!provider || !edge || !directory || !output) {
    throw new Error(
        "Usage: run.ts <provider-image> <edge-image> <input-directory> <report-json> [provider-memory-gib]",
    );
}
const input = await fullBuildInput(resolve(directory));
const requests: { path: string; durationMs: number; status: number }[] = [];
const report: Record<string, unknown> = {
    startedAt: new Date().toISOString(),
    provider,
    edge,
    sourceDigest: digest(input.sourceJson),
    expectedDigest: input.expectedDigest,
    sourceFiles: input.files,
    historyReleases: 198,
    historyMetadataBytes: 81770878,
    sharedDevelopmentHost: true,
};
console.info("[full-build] starting disposable deployment");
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
try {
    const anonymous = new RepositoryNamespaceClient(stack.repositoryUrl, { allowInsecureHttp: true });
    const credential = {
        origin: new URL(stack.repositoryUrl).origin,
        repositoryId: await anonymous.identity(),
        resolveToken: async () => stack.repository.pat.token,
    };
    const namespaces = new RepositoryNamespaceClient(stack.repositoryUrl, { allowInsecureHttp: true, credential });
    await namespaces.claim("cyaxis-agency");
    const owned = await namespaces.ownedCredential("cyaxis-agency");
    console.info("[full-build] restoring 198 published releases outside timing");
    await restoreHistory(stack.providerName, input.history);
    console.info("[full-build] submitting the exact editable source build");
    const client = new RemoteRepositoryClient(stack.repositoryUrl, owned, {
        allowInsecureHttp: true,
        request: async (url, init) => {
            const started = performance.now();
            const response = await fetch(url, init);
            requests.push({
                path: url.pathname.split("/").at(-1)!,
                durationMs: performance.now() - started,
                status: response.status,
            });
            return response;
        },
    });
    const envelope = {
        kind: "collection" as const,
        canonicalJson: input.canonicalJson,
        sourceJson: input.sourceJson,
        assets: [],
    };
    const started = performance.now();
    try {
        report.clientResult = await client.push(envelope);
        report.clientSucceeded = true;
    } catch (error) {
        report.clientSucceeded = false;
        report.clientErrorType = error instanceof Error ? error.name : "unknown";
    }
    report.clientDurationMs = performance.now() - started;
    let builds: Record<string, unknown>[] = [];
    for (let attempt = 0; attempt < 360; attempt++) {
        builds = await buildReports(stack.providerName);
        if (builds.length) {
            break;
        }
        await Bun.sleep(500);
    }
    expect(builds.length).toBeGreaterThan(0);
    expect(builds[0]!.success).toBe(true);
    report.remoteCompletedMs = performance.now() - started;
    report.builds = builds;
    const coordinate = {
        kind: "collection" as const,
        publisherId: "cyaxis-agency",
        id: collectionId,
        version: "0.2.0",
    };
    expect((await client.pull(coordinate)).expectedDigest).toBe(input.expectedDigest);
    const source = await fetch(`${stack.repositoryUrl}/.cms/call/ulvia/repository/v1/source-snapshots`, {
        method: "QUERY",
        headers: { authorization: `Bearer ${stack.repository.pat.token}`, "content-type": "application/json" },
        body: JSON.stringify({
            namespace: "cyaxis-agency",
            namespaceRevision: owned.revision,
            collectionId,
            version: "0.2.0",
        }),
        signal: AbortSignal.timeout(30_000),
    });
    expect(source.status).toBe(200);
    const retained = (await source.json()) as { sourceJson: string; releaseDigest: string };
    expect(retained.releaseDigest).toBe(input.expectedDigest);
    expect(digest(canonicalizeIJson(JSON.parse(retained.sourceJson)))).toBe(
        digest(canonicalizeIJson(JSON.parse(input.sourceJson))),
    );
    report.sourcesPreserved = true;
    const retryStarted = performance.now();
    report.exactRetry = await client.push(envelope);
    report.exactRetryMs = performance.now() - retryStarted;
    expect((report.exactRetry as { digest: string }).digest).toBe(input.expectedDigest);
    report.replayBuilds = (await buildReports(stack.providerName)).slice(builds.length);
    report.status = "passed";
} finally {
    report.requests = requests;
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
    await stack.close();
    console.log(
        JSON.stringify({
            report: resolve(output),
            status: report.status,
            clientSucceeded: report.clientSucceeded,
            clientDurationMs: report.clientDurationMs,
        }),
    );
}

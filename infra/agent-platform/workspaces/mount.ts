import { join, resolve } from "node:path";
import { WorkspaceWorkerClient, connectWorkspaceWorker } from "@bernouy/sandbox/worker";
process.umask(0o077);
const repository = resolve(import.meta.dir, "../../.."),
    root = join(repository, "artifacts/agent-system"),
    visual = join(root, "visual"),
    plan = await Bun.file(join(visual, "workspace-transition.json")).json(),
    operator = await Bun.file(join(root, "configuration.json")).json();
if (plan.format !== "visual-workspaces-transition/v1" || plan.origin !== "http://agent-visual.localhost:18800") {
    throw new Error("Only the prepared visual fixture is authorized");
}
async function command(path: string, args: string[] = [], env: Record<string, string> = {}) {
    const child = Bun.spawn([process.execPath, "--no-macros", "run", join(repository, path), ...args], {
        stdout: "inherit",
        stderr: "inherit",
        env: { ...process.env, ...env },
    });
    if (await child.exited) {
        throw new Error(`Fixture transition command failed: ${path}`);
    }
}
// Restart only this previously provisioned empty worker, after verifying the exact owned PID.
const workerRoot = join(root, "ws/local-workspace"),
    workerFile = join(workerRoot, "configuration.json"),
    config = await Bun.file(workerFile).json(),
    pid = Number(await Bun.file(join(workerRoot, "worker.pid")).text()),
    args = await Bun.file(`/proc/${pid}/cmdline`)
        .text()
        .catch(() => "");
if (args) {
    if (!args.includes(workerFile + "\0") || !args.includes("sandbox-worker/src/index.ts\0")) {
        throw new Error("Refusing a foreign worker");
    }
    const client = new WorkspaceWorkerClient((signal) => connectWorkspaceWorker(config.listen, signal));
    const status = await client.status(AbortSignal.timeout(10000));
    if (status.active !== 0 || status.retained !== 0) {
        throw new Error("Inspect existing workspaces before changing this fixture worker");
    }
    process.kill(pid, "SIGTERM");
    const until = Date.now() + 70000;
    while (
        (
            await Bun.file(`/proc/${pid}/cmdline`)
                .text()
                .catch(() => "")
        ).length
    ) {
        if (Date.now() > until) {
            throw new Error("Owned worker failed to drain");
        }
        await Bun.sleep(50);
    }
}
await command("infra/agent-platform/workstation/provision.ts", [
    join(repository, "artifacts/agent-platform/workstation/image-feed483c444ca0825155/receipt.json"),
]);
await command("packages/runtimes/ulvia-provider-server/src/maintenance/execution/update.ts", [
    join(visual, "workspace-resource-update.json"),
]);
await command(
    "packages/runtimes/ulvia-provider-server/src/maintenance/execution/workspaces.ts",
    [join(visual, "workspace-allocation.json")],
    {
        CMS_KEK_ACTIVE_ID: "system-lab",
        CMS_KEK_RING_JSON: JSON.stringify({ "system-lab": operator.kek }),
    },
);
const profileFile = join(root, "execution-profile.json"),
    profile = await Bun.file(profileFile).json();
if (profile.format !== "execution-profile/v4") {
    throw new Error("Inspect an already transitioned profile before retrying");
}
await Bun.write(join(root, "execution-profile-before-workspaces.json"), JSON.stringify(profile));
await Bun.write(
    profileFile,
    JSON.stringify({ ...profile, format: "execution-profile/v4", workspacesFile: plan.nodesFile }),
);
await command("infra/agent-platform/application/restart.ts");
async function operatorCall(suffix: string, input: unknown) {
    const response = await fetch(
        `http://127.0.0.1:18803/ulvia/operator/instances/${encodeURIComponent(plan.instanceId)}/system${suffix}`,
        {
            method: "POST",
            headers: { authorization: `Bearer ${operator.operatorToken}`, "content-type": "application/json" },
            body: JSON.stringify(input),
            signal: AbortSignal.timeout(180000),
        },
    );
    const value = await response.json();
    if (!response.ok) {
        throw new Error(
            `System fixture transition refused (${response.status}): ${JSON.stringify(value).slice(0, 1000)}`,
        );
    }
    return value;
}
const review = await operatorCall("/plan", plan.input);
await Bun.write(join(visual, "workspace-system-review.json"), JSON.stringify(review, null, 2));
const changed = review.target.contracts.filter((next: { contractId: string; digest: string }) => {
    const old = review.source.contracts.find((before: { contractId: string }) => before.contractId === next.contractId);
    return !old || old.digest !== next.digest;
});
if (
    review.target.manifest.version !== "2.6.0" ||
    changed.length !== 2 ||
    changed.some(
        (c: { contractId: string; version: string }) =>
            !["ulvia/agents", "ulvia/sandbox"].includes(c.contractId) || c.version !== "1.1.0",
    )
) {
    throw new Error("Review contains changes beyond the two workspace contracts");
}
console.log(JSON.stringify({ reviewed: true, changes: changed, planDigest: review.planDigest }));
const result = await operatorCall("", { ...plan.input, planDigest: review.planDigest });
await Bun.write(join(visual, "workspace-system-applied.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ mounted: true, origin: plan.origin, manifest: review.target.manifest.version }));

import { dirname, join, resolve } from "node:path";
/** Reopen operator-owned local workers before the Provider; remote pool nodes keep their own lifecycle. */
export async function startLocalWorkspaceWorkers(root: string) {
    const profileFile = Bun.file(join(root, "execution-profile.json"));
    if (!(await profileFile.exists())) {
        return;
    }
    const profile = await profileFile.json();
    if (!profile.workspacesFile) {
        return;
    }
    const nodes = await Bun.file(profile.workspacesFile).json();
    if (nodes.format !== "workspace-pool-nodes/v1" || !Array.isArray(nodes.nodes)) {
        throw new Error("Invalid workspace node receipt");
    }
    for (const node of nodes.nodes) {
        if (node.endpoint?.kind !== "unix") {
            continue;
        }
        if (typeof node.id !== "string" || !/^[a-z][a-z0-9-]{0,31}$/u.test(node.id)) {
            throw new Error("Invalid local worker identity");
        }
        const configuration = await Bun.file(join(root, "ws", node.id, "configuration.json")).json();
        if (
            configuration.workerId !== node.id ||
            configuration.listen?.kind !== "unix" ||
            configuration.listen.path !== node.endpoint.path
        ) {
            throw new Error("Local worker endpoint does not match its operator configuration");
        }
        const image = join(dirname(configuration.machine.rootfs), "receipt.json");
        const child = Bun.spawn(
            [process.execPath, "--no-macros", resolve(import.meta.dir, "../workstation/provision.ts"), image, node.id],
            { stdout: "pipe", stderr: "inherit" },
        );
        const text = await new Response(child.stdout).text();
        if (await child.exited) {
            throw new Error("Local workspace worker did not reopen");
        }
        const receipt = JSON.parse(text);
        if (receipt.workerId !== node.id || receipt.imageDigest !== node.imageDigest) {
            throw new Error("Worker reopened with a different pinned image");
        }
    }
}

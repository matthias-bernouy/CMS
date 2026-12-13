import { expect, test } from "bun:test";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    WorkspaceWorkerClient,
    WorkspaceBridgeRefusal,
    workspaceConnectionHandler,
    connectWorkspaceWorker,
} from "../../src/exports/worker";
import { fixture, identity, signal } from "./fixture";

test("concurrent bridge calls remain correlated; absent values and public refusals do not break later calls or leak host errors", async () => {
    const f = await fixture();
    f.options.driver.execute = async (_record, _id, _code, bridge) => {
        const results = await Promise.allSettled([
            bridge("slow", []),
            bridge("missing", []),
            bridge("refusal", []),
            bridge("private", []),
            bridge("last", []),
        ]);
        return JSON.stringify(results.map((r) => (r.status === "fulfilled" ? r.value : r.reason.message)));
    };
    const root = await mkdtemp(join(tmpdir(), "ulvia-bridge-"));
    const handler = workspaceConnectionHandler({
        controller: f.controller,
        authenticate: async () => "provider",
        maximumConnections: 2,
        deadlineMilliseconds: 10000,
    });
    const server = createServer((socket) => {
        void handler.accept(socket);
    });
    const path = join(root, "worker.sock");
    try {
        await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(path, resolve);
        });
        const client = new WorkspaceWorkerClient((abort) => connectWorkspaceWorker({ kind: "unix", path }, abort));
        const id = identity();
        await client.create(id, signal());
        const calls: string[] = [];
        const result = await client.execute(
            id,
            1,
            crypto.randomUUID(),
            "parallel",
            async (method) => {
                calls.push(method);
                if (method === "slow") {
                    await Bun.sleep(20);
                    return "first";
                }
                if (method === "missing") {
                    return undefined;
                }
                if (method === "refusal") {
                    throw new WorkspaceBridgeRefusal("Capability refused (BUSY)");
                }
                if (method === "private") {
                    throw new Error("private-server-secret");
                }
                return "last";
            },
            signal(),
        );
        expect(result.error).toBeNull();
        expect(JSON.parse(result.output)).toEqual([
            "first",
            null,
            "Capability refused (BUSY)",
            "Provider capability bridge refused",
            "last",
        ]);
        expect(calls).toEqual(["slow", "missing", "refusal", "private", "last"]);
        expect(result.output).not.toContain("private-server-secret");
        await client.remove(id, 1, (await client.get(id, signal())).revision, signal());
    } finally {
        handler.abort();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await rm(root, { recursive: true, force: true });
    }
});

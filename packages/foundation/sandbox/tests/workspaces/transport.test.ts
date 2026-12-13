import { expect, test } from "bun:test";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { WorkspaceWorkerClient, workspaceConnectionHandler, connectWorkspaceWorker } from "../../src/exports/worker";
import { fixture, identity, signal } from "./fixture";
test("worker transport scopes owners by authenticated service and forwards only execution-bound bridge calls", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-worker-rpc-")),
        f = await fixture();
    const handlers = ["provider-a", "provider-b"].map((principal) =>
        workspaceConnectionHandler({
            controller: f.controller,
            authenticate: async () => principal,
            maximumConnections: 4,
            deadlineMilliseconds: 10000,
        }),
    );
    const servers = handlers.map((handler) =>
        createServer((socket) => {
            void handler.accept(socket);
        }),
    );
    try {
        await Promise.all(
            servers.map(
                (server, index) =>
                    new Promise<void>((resolve, reject) => {
                        server.once("error", reject);
                        server.listen(join(root, `${index}.sock`), resolve);
                    }),
            ),
        );
        const clients = servers.map(
            (_server, index) =>
                new WorkspaceWorkerClient((abort) =>
                    connectWorkspaceWorker({ kind: "unix", path: join(root, `${index}.sock`) }, abort),
                ),
        );
        const id = identity("same-owner-string");
        await clients[0]!.create(id, signal());
        await expect(clients[1]!.get(id, signal())).rejects.toThrow("NOT_FOUND");
        expect((await clients[1]!.list(id.owner, null, 50, signal())).items).toHaveLength(0);
        let calls = 0;
        const result = await clients[0]!.execute(
            id,
            1,
            crypto.randomUUID(),
            "bridge",
            async () => {
                calls++;
                return { value: 42 };
            },
            signal(),
        );
        expect(result).toEqual({ output: '{"value":42}', error: null });
        expect(calls).toBe(1);
        let admitted = 0;
        await expect(
            clients[0]!.execute(
                id,
                99,
                crypto.randomUUID(),
                "mutate",
                async () => null,
                signal(),
                async () => {
                    admitted++;
                },
            ),
        ).rejects.toThrow("STALE_TARGET");
        expect(admitted).toBe(0);
        await expect(
            clients[0]!.execute(
                id,
                1,
                crypto.randomUUID(),
                "mutate",
                async () => null,
                signal(),
                async () => {
                    admitted++;
                    throw new Error("Current task revoked");
                },
            ),
        ).rejects.toThrow("Current task revoked");
        expect(admitted).toBe(1);
        expect(f.calls.executes).toBe(1);
        expect(await clients[0]!.sequence(id, signal())).toEqual({ incarnation: 1, nextSequence: 1 });
        await expect(clients[1]!.sequence(id, signal())).rejects.toThrow("NOT_FOUND");
        const sequenced = crypto.randomUUID();
        expect(
            await clients[0]!.execute(
                id,
                1,
                sequenced,
                "bridge",
                async () => ({ value: 7 }),
                signal(),
                async () => {
                    admitted++;
                },
                1,
            ),
        ).toEqual({ output: '{"value":7}', error: null });
        expect(admitted).toBe(2);
        expect(await clients[0]!.sequence(id, signal())).toEqual({ incarnation: 1, nextSequence: 2 });
        await expect(
            clients[0]!.execute(id, 1, crypto.randomUUID(), "mutate", async () => null, signal(), undefined, 1),
        ).rejects.toThrow("RESULT_EXPIRED");
        await clients[0]!.suspend(id, 1, signal());
        expect((await clients[0]!.get(id, signal())).state).toBe("suspended");
        expect((await clients[0]!.resume(id, 1, signal())).incarnation).toBe(2);
        await clients[0]!.remove(id, 2, (await clients[0]!.get(id, signal())).revision, signal());
        expect(f.calls.executes).toBe(2);
    } finally {
        for (const handler of handlers) {
            handler.abort();
        }
        await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
        await rm(root, { recursive: true, force: true });
    }
});
test("unauthorized worker transport never inspects an owner or boots compute", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-worker-denied-")),
        f = await fixture();
    const handler = workspaceConnectionHandler({
        controller: f.controller,
        authenticate: async () => {
            throw new Error("Unenrolled certificate");
        },
        maximumConnections: 1,
        deadlineMilliseconds: 1000,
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
        await expect(client.create(identity(), signal())).rejects.toThrow();
        expect(f.calls.opens).toBe(0);
        expect(f.stored.size).toBe(0);
    } finally {
        handler.abort();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await rm(root, { recursive: true, force: true });
    }
});

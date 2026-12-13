import { expect, test } from "bun:test";
import { WorkspaceController, workspaceKey } from "@bernouy/sandbox/workspaces";
import type { WorkspaceRecord } from "@bernouy/sandbox/workspaces";
import { WorkspaceWorkerClient, connectWorkspaceWorker } from "@bernouy/sandbox/worker";
import { listenWorker } from "../src/runtime/listener";
import { certificates } from "./certificates.fixture";
test("remote worker requires an enrolled client certificate and verifies the server identity before dispatch", async () => {
    const tls = await certificates();
    const rows = new Map<string, WorkspaceRecord>();
    let boots = 0;
    const controller = await WorkspaceController.open({
        store: {
            load: async () => [],
            save: async (record) => {
                rows.set(workspaceKey(record), structuredClone(record));
            },
        },
        now: Date.now,
        assertHeld() {},
        limits: {
            maximumWorkspaces: 2,
            maximumActive: 1,
            maximumPerOwner: 2,
            maximumActivePerOwner: 1,
            maximumExecutions: 128,
            maximumOutputBytes: 65536,
            idleMilliseconds: 900000,
            retentionMilliseconds: 86400000,
        },
        driver: {
            imageDigest: `sha256:${"a".repeat(64)}`,
            recover: async () => {},
            open: async () => {
                boots++;
            },
            execute: async (_r, _id, _code, bridge) => JSON.stringify(await bridge("call", [])),
            suspend: async () => {
                throw new Error("Not used by this transport fixture");
            },
            stop: async () => {},
            remove: async () => {},
        },
    });
    const server = await listenWorker(
        {
            listen: {
                kind: "tls",
                host: "127.0.0.1",
                port: tls.port,
                certificateFile: tls.file("server.crt"),
                privateKeyFile: tls.file("server.key"),
                caFile: tls.file("ca.crt"),
                clients: [{ principal: "cms-provider", fingerprint256: tls.clientFingerprint }],
            },
        },
        controller,
        () => ({ workerId: "tls-worker", hostId: "host-a" }),
    );
    try {
        const endpoint = {
            kind: "tls" as const,
            host: "127.0.0.1",
            port: tls.port,
            serverName: "localhost",
            ca: await tls.text("ca.crt"),
            certificate: await tls.text("client.crt"),
            privateKey: await tls.text("client.key"),
        };
        const target = { workerId: "tls-worker", hostId: "host-a", imageDigest: `sha256:${"a".repeat(64)}` };
        const client = new WorkspaceWorkerClient((signal) => connectWorkspaceWorker(endpoint, signal), target);
        const identity = { owner: "instance-a/provider-a", id: crypto.randomUUID() };
        const signal = () => AbortSignal.timeout(10000);
        await client.create(identity, signal());
        expect(boots).toBe(1);
        const wrongHost = new WorkspaceWorkerClient((abort) => connectWorkspaceWorker(endpoint, abort), {
            ...target,
            hostId: "another-host",
        });
        await expect(wrongHost.create({ ...identity, id: crypto.randomUUID() }, signal())).rejects.toThrow();
        const wrongImage = new WorkspaceWorkerClient((abort) => connectWorkspaceWorker(endpoint, abort), {
            ...target,
            imageDigest: `sha256:${"b".repeat(64)}`,
        });
        await expect(wrongImage.get(identity, signal())).rejects.toThrow();
        const unpinned = new WorkspaceWorkerClient((abort) => connectWorkspaceWorker(endpoint, abort));
        await expect(unpinned.get(identity, signal())).rejects.toThrow();
        const unregistered = {
            ...endpoint,
            certificate: await tls.text("unenrolled.crt"),
            privateKey: await tls.text("unenrolled.key"),
        };
        const forbidden = new WorkspaceWorkerClient((abort) => connectWorkspaceWorker(unregistered, abort));
        await expect(forbidden.create({ ...identity, id: crypto.randomUUID() }, signal())).rejects.toThrow();
        const wrongServer = new WorkspaceWorkerClient((abort) =>
            connectWorkspaceWorker({ ...endpoint, serverName: "foreign.example.test" }, abort),
        );
        await expect(wrongServer.get(identity, signal())).rejects.toThrow();
        const noCertificate = new WorkspaceWorkerClient((abort) =>
            connectWorkspaceWorker({ ...endpoint, certificate: "", privateKey: "" }, abort),
        );
        await expect(noCertificate.get(identity, signal())).rejects.toThrow();
        const output = await client.execute(
            identity,
            1,
            crypto.randomUUID(),
            "read",
            async () => ({ value: 42 }),
            signal(),
        );
        expect(output.output).toBe('{"value":42}');
        expect(boots).toBe(1);
        expect(rows.size).toBe(1);
        await client.remove(identity, 1, (await client.get(identity, signal())).revision, signal());
    } finally {
        await server.stopAccepting();
        await server.close();
        await tls.cleanup();
    }
}, 30000);

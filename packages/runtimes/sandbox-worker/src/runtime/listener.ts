import { workspaceOperationMilliseconds } from "./budgets";
import { createServer } from "node:net";
import type { Server } from "node:net";
import { createServer as createTlsServer } from "node:tls";
import { chmod, lstat, mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { workspaceConnectionHandler } from "@bernouy/sandbox/worker";
import type { WorkspaceController } from "@bernouy/sandbox/workspaces";
import type { TLSSocket } from "node:tls";
import type { WorkerConfiguration } from "../configuration";
import { privateFile } from "../configuration";
export async function listenWorker(
    config: Pick<WorkerConfiguration, "listen">,
    controller: WorkspaceController,
    describe: () => Record<string, unknown> = () => ({}),
) {
    const listen = config.listen;
    const handler = workspaceConnectionHandler({
        describe,
        controller,
        maximumConnections: 32,
        deadlineMilliseconds: workspaceOperationMilliseconds,
        async authenticate(socket) {
            if (listen.kind === "unix") {
                return listen.principal;
            }
            const tls = socket as TLSSocket;
            if (!tls.authorized || tls.alpnProtocol !== "ulvia-workspace/1") {
                throw new Error("Worker client certificate not authorized");
            }
            const fingerprint = tls.getPeerCertificate().fingerprint256?.replaceAll(":", "").toLowerCase();
            const client = listen.clients.find((c) => c.fingerprint256.toLowerCase() === fingerprint);
            if (!client) {
                throw new Error("Worker client certificate not enrolled");
            }
            return client.principal;
        },
    });
    let server: Server;
    if (listen.kind === "unix") {
        await mkdir(dirname(listen.path), { mode: 0o700, recursive: true });
        const parent = await lstat(dirname(listen.path));
        if (
            !parent.isDirectory() ||
            parent.isSymbolicLink() ||
            (parent.mode & 0o077) !== 0 ||
            parent.uid !== process.getuid!()
        ) {
            throw new Error("Worker socket requires a private owned directory");
        }
        const old = await lstat(listen.path).catch(() => null);
        if (old && !old.isSocket()) {
            throw new Error("Worker socket path contains another resource");
        }
        if (old) {
            await rm(listen.path);
        }
        server = createServer((socket) => {
            void handler.accept(socket);
        });
        server.maxConnections = 64;
        await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(listen.path, resolve);
        });
        await chmod(listen.path, 0o600);
    } else {
        const [cert, key, ca] = await Promise.all([
            privateFile(listen.certificateFile, 65536),
            privateFile(listen.privateKeyFile, 65536),
            privateFile(listen.caFile, 65536),
        ]);
        server = createTlsServer(
            {
                cert: await cert.text(),
                key: await key.text(),
                ca: await ca.text(),
                requestCert: true,
                rejectUnauthorized: true,
                minVersion: "TLSv1.3",
                handshakeTimeout: 5000,
                ALPNProtocols: ["ulvia-workspace/1"],
            },
            (socket) => {
                void handler.accept(socket);
            },
        );
        server.maxConnections = 64;
        await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(listen.port, listen.host, resolve);
        });
    }
    const owned = server;
    return {
        handler,
        async stopAccepting() {
            handler.drain();
            owned.close();
        },
        async close() {
            handler.abort();
            if (listen.kind === "unix") {
                await rm(listen.path, { force: true });
            }
        },
    };
}

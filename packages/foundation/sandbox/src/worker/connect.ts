import { createConnection } from "node:net";
import { connect as tlsConnect } from "node:tls";
import type { Socket } from "node:net";
export type WorkerEndpoint =
    | { kind: "unix"; path: string }
    | {
          kind: "tls";
          host: string;
          port: number;
          serverName: string;
          ca: string;
          certificate: string;
          privateKey: string;
      };
/** TLS material is injected by the operator runtime; no credential/path is accepted from a capability input. */
export function connectWorkspaceWorker(endpoint: WorkerEndpoint, signal: AbortSignal): Promise<Socket> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const socket =
            endpoint.kind === "unix"
                ? createConnection(endpoint.path)
                : tlsConnect({
                      host: endpoint.host,
                      port: endpoint.port,
                      servername: endpoint.serverName,
                      ca: endpoint.ca,
                      cert: endpoint.certificate,
                      key: endpoint.privateKey,
                      rejectUnauthorized: true,
                      minVersion: "TLSv1.3",
                      ALPNProtocols: ["ulvia-workspace/1"],
                  });
        const fail = (error: Error) => {
            signal.removeEventListener("abort", abort);
            socket.destroy();
            reject(error);
        };
        const abort = () => fail(new Error("Worker connection cancelled"));
        socket.once("error", fail);
        signal.addEventListener("abort", abort, { once: true });
        socket.setTimeout(10000, () => fail(new Error("Worker connection handshake timed out")));
        socket.once(endpoint.kind === "unix" ? "connect" : "secureConnect", () => {
            if (
                endpoint.kind === "tls" &&
                "authorized" in socket &&
                (!socket.authorized || !("alpnProtocol" in socket) || socket.alpnProtocol !== "ulvia-workspace/1")
            ) {
                fail(new Error("Worker TLS identity or protocol mismatch"));
                return;
            }
            signal.removeEventListener("abort", abort);
            socket.setTimeout(0);
            // The framed channel adds its own error handler after this promise resolves.
            resolve(socket);
        });
        if (signal.aborted) {
            abort();
        }
    });
}

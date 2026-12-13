import { createServer } from "node:http";
import { connect, isIP } from "node:net";
import type { Socket } from "node:net";
import { lookup } from "node:dns/promises";
import { unlink } from "node:fs/promises";
import type { PublicProxyOptions, ProxyNetwork } from "../interfaces/Proxy";
import { destination, resolvePublic } from "./destination";
import { connectionAdmission } from "./rate";
const defaultNetwork: ProxyNetwork = {
    resolve: async (host) =>
        (await lookup(host, { all: true, family: 4, verbatim: true })).map(({ address }) => address),
    dial: (address, port) => connect({ host: address, port, family: 4 }),
};
/** Listen only on a host-owned Unix endpoint exposed by one microVM's vsock. */
export async function createPublicProxy(options: PublicProxyOptions, network: ProxyNetwork = defaultNetwork) {
    options = {
        ...options,
        hosts: options.hosts === null ? null : [...options.hosts],
        deniedAddresses: [...(options.deniedAddresses ?? [])],
    };
    const { maximumConnections, maximumRequests, maximumBytes, connectionSeconds } = options;
    if (
        [maximumConnections, connectionSeconds, ...[maximumRequests, maximumBytes].filter((n) => n !== null)].some(
            (n) => !Number.isSafeInteger(n) || n < 1,
        ) ||
        maximumConnections > 64 ||
        (maximumRequests !== null && maximumRequests > 4096) ||
        (maximumBytes !== null && maximumBytes > 1024 ** 3) ||
        connectionSeconds > 120 ||
        (options.deniedAddresses?.length ?? 0) > 256 ||
        options.deniedAddresses?.some((address) => isIP(address) === 0) ||
        options.socketPath.length > 100
    ) {
        throw new Error("Invalid execution proxy bounds");
    }
    const admitConnection = connectionAdmission(options.connectionRate);
    const sockets = new Set<Socket>();
    let requests = 0,
        bytes = 0,
        pending = 0,
        closed = false;
    let acceptedConnections = 0;
    let shutdown: Promise<void> | undefined;
    const stopServer = () =>
        (shutdown ??= new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
        ));
    const deny = (socket: Socket) => {
        socket.destroy();
    };
    const track = (socket: Socket) => {
        sockets.add(socket);
        socket.on("error", () => {});
        socket.once("close", () => sockets.delete(socket));
        socket.on("data", count);
        socket.setTimeout(connectionSeconds * 1000, () => socket.destroy());
        return socket;
    };
    const retire = () => {
        closed = true;
        for (const socket of sockets) {
            socket.destroy();
        }
        void stopServer().catch(() => {});
    };
    const count = (chunk: Buffer) => {
        bytes += chunk.byteLength;
        if (maximumBytes !== null && bytes > maximumBytes) {
            retire();
        }
    };
    const server = createServer(
        {
            maxHeaderSize: 16384,
            requestTimeout: connectionSeconds * 1000,
            headersTimeout: Math.min(5000, connectionSeconds * 1000),
            keepAliveTimeout: 1000,
        },
        (_request, response) => {
            // Execution traffic uses HTTPS CONNECT; HTTP is refused instead of bypassing policy.
            response.writeHead(403, { connection: "close", "content-length": "0" });
            response.end();
        },
    );
    server.on("connection", (socket) => {
        if (
            closed ||
            !admitConnection() ||
            (maximumRequests !== null && ++acceptedConnections > maximumRequests) ||
            sockets.size >= maximumConnections * 2
        ) {
            deny(socket);
            return;
        }
        track(socket);
    });
    server.on("clientError", (_error, socket) => socket.destroy());
    server.on("upgrade", (_request, socket) => socket.destroy());
    server.on("connect", (request, incoming, head) => {
        const client = incoming as Socket;
        client.pause();
        void (async () => {
            requests++;
            if (closed || (maximumRequests !== null && requests > maximumRequests) || pending >= maximumConnections) {
                throw new Error("Proxy admission exceeded");
            }
            pending++;
            let remote: Socket | undefined;
            try {
                await options.authorize();
                const url = destination(request.url ?? "", true, options.hosts);
                const address = await resolvePublic(url, network);
                if (options.deniedAddresses?.includes(address)) {
                    throw new Error("Destination belongs to the protected host");
                }
                await options.authorize();
                if (closed || client.destroyed) {
                    throw new Error("Proxy generation retired");
                }
                remote = track(network.dial(address, 443));
                const peer = remote;
                client.once("close", () => peer.destroy());
                peer.once("close", () => client.destroy());
                peer.once("error", () => client.destroy());
                peer.setTimeout(5000, () => peer.destroy());
                peer.once("connect", () => {
                    peer.setTimeout(connectionSeconds * 1000, () => peer.destroy());
                    if (closed || client.destroyed) {
                        peer.destroy();
                        return;
                    }
                    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
                    if (head.length) {
                        if (!closed) {
                            peer.write(head);
                        }
                    }
                    // track() already counts both streams, including CONNECT head bytes.
                    client.pipe(peer);
                    peer.pipe(client);
                });
                await new Promise<void>((resolve) => peer.once("close", resolve));
            } finally {
                pending--;
                remote?.destroy();
            }
        })().catch(() => client.destroy());
    });
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(options.socketPath, () => {
            server.removeListener("error", reject);
            resolve();
        });
    });
    return {
        usage: () => ({ requests, bytes, pending }),
        async close() {
            retire();
            await stopServer();
            await unlink(options.socketPath).catch((error: NodeJS.ErrnoException) => {
                if (error.code !== "ENOENT") {
                    throw error;
                }
            });
        },
    };
}

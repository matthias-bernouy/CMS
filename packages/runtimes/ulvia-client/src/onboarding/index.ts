import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { UlviaClient, clientOrigin } from "@bernouy/ulvia-client";
import { saveConnection } from "../config";
import type { ConnectionResult } from "./server";
import { connectionHandler } from "./server";
import { connectWithPassword } from "./password";

export async function startBrowserConnection(options: {
    origin: string;
    configDirectory: string;
    fetch?: typeof fetch;
    lifetimeMs?: number;
    signal?: AbortSignal;
}) {
    const origin = clientOrigin(options.origin);
    const lifetime = options.lifetimeMs ?? 300_000;
    if (!Number.isSafeInteger(lifetime) || lifetime < 1 || lifetime > 300_000) {
        throw new Error("Invalid connection lifetime");
    }
    options.signal?.throwIfAborted();
    const controller = new AbortController();
    const result = Promise.withResolvers<ConnectionResult>();
    let finished = false;
    let handler: ReturnType<typeof connectionHandler> | undefined;
    const server = createServer((request, response) => {
        if (handler) {
            void handler(request, response).catch(() => {
                if (!response.headersSent) {
                    response.writeHead(500).end("Connection unavailable.");
                } else {
                    response.destroy();
                }
            });
        } else {
            response.writeHead(503).end();
        }
    });
    server.maxConnections = 8;
    server.maxHeadersCount = 24;
    server.headersTimeout = 10_000;
    server.requestTimeout = 10_000;
    server.keepAliveTimeout = 1000;
    server.setTimeout(45_000, (socket) => socket.destroy());
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") {
        server.close();
        throw new Error("Local connection address is unavailable");
    }
    const url = `http://127.0.0.1:${address.port}/${randomBytes(32).toString("base64url")}`;
    const finish = (value: ConnectionResult) => {
        if (finished) {
            return;
        }
        finished = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", cancel);
        controller.abort();
        server.close();
        server.closeIdleConnections();
        const cleanup = setTimeout(() => server.closeAllConnections(), 100);
        cleanup.unref();
        result.resolve(value);
    };
    const cancel = () => finish({ connected: false, origin, reason: "closed" });
    const expiresAt = Date.now() + lifetime;
    const timer = setTimeout(() => finish({ connected: false, origin, reason: "expired" }), lifetime);
    options.signal?.addEventListener("abort", cancel, { once: true });
    const connect = async (token: string) => {
        const client = new UlviaClient({
            origin,
            timeoutMs: 8000,
            token: () => token,
            fetch: Object.assign(
                (input: RequestInfo | URL, init?: RequestInit) =>
                    (options.fetch ?? fetch)(input, {
                        ...init,
                        signal: AbortSignal.any([controller.signal, ...(init?.signal ? [init.signal] : [])]),
                    }),
                { preconnect: (options.fetch ?? fetch).preconnect },
            ),
        });
        await client.discover({ limit: 1 });
        controller.signal.throwIfAborted();
        await saveConnection(options.configDirectory, origin, token, { signal: controller.signal, expiresAt });
    };
    handler = connectionHandler({
        origin,
        url,
        signal: controller.signal,
        connect: async (token) => {
            await connect(token);
            finish({ connected: true, origin });
        },
        connectPassword: async (email, password) => {
            await connectWithPassword({
                origin,
                email,
                password,
                signal: controller.signal,
                fetch: options.fetch,
                connect,
            });
            finish({ connected: true, origin });
        },
        finish,
    });
    if (options.signal?.aborted) {
        cancel();
    }
    return { url, completion: result.promise, close: cancel };
}

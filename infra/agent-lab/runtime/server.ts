import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Store } from "../backend/store";
import { Agent } from "../backend/agent";
import { nativeRequest } from "../backend/gateway";
import { handleApi } from "./api";
import type { LabConfig } from "../backend/types";

process.umask(0o077);
const config = (await Bun.file(Bun.argv[2]!).json()) as LabConfig;
await mkdir(join(config.root, "model"), { recursive: true, mode: 0o700 });
const store = new Store(config.root);
await store.load();
const agent = new Agent(config, store);
const prefix = "/.cms/agent-lab";
const headers = {
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "content-security-policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const json = (value: unknown, status = 200) => Response.json(value, { status, headers });
const server = Bun.serve({
    hostname: "127.0.0.1",
    port: Number(new URL(config.origin).port),
    maxRequestBodySize: 64 * 1024,
    async fetch(request) {
        const url = new URL(request.url);
        const allowed = [
            new URL(config.origin).host,
            new URL(config.origin.replace("agent.localhost", "control.localhost")).host,
        ];
        if (!allowed.includes(url.host)) {
            return json({ error: "Unknown lab host" }, 403);
        }
        if (!url.pathname.startsWith(prefix)) {
            try {
                const response = await nativeRequest(
                    config,
                    `${url.pathname}${url.search}`,
                    {
                        method: request.method,
                        headers: request.headers,
                        ...(["GET", "HEAD"].includes(request.method) ? {} : { body: request.body }),
                        signal: request.signal,
                    },
                    url.origin,
                );
                return response;
            } catch {
                return json({ error: "CMS is starting" }, 503);
            }
        }
        const suffix = url.pathname.slice(prefix.length);
        if (
            request.method === "GET" &&
            ["", "/", "/app.js", "/client.js", "/scope.js", "/style.css"].includes(suffix)
        ) {
            const name = suffix.length > 1 ? suffix.slice(1) : "index.html";
            return new Response(Bun.file(resolve(import.meta.dir, "../ui", name)), {
                headers: {
                    ...headers,
                    "content-type": name.endsWith("html")
                        ? "text/html; charset=utf-8"
                        : name.endsWith("js")
                          ? "text/javascript"
                          : "text/css",
                },
            });
        }
        if (suffix === "/health" && request.method === "GET") {
            try {
                // Reading the store fences readiness after an uncertain write.
                store.state;
                return json({ ready: true, model: config.model, prototype: true });
            } catch {
                return json({ ready: false, recoveryRequired: true, prototype: true }, 503);
            }
        }
        if (!suffix.startsWith("/api/")) {
            return json({ error: "Not found" }, 404);
        }
        return handleApi(config, Bun.argv[2]!, store, agent, request, suffix, json);
    },
});
await Bun.write(join(config.root, "server.pid"), String(process.pid));
console.log(`Agent lab listening at ${config.origin}${prefix}`);
process.on("SIGTERM", () => {
    for (const controller of agent.active.values()) {
        controller.abort();
    }
    server.stop();
});

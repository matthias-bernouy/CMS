import { join } from "node:path";
import { forward } from "./forward";
const config = await Bun.file(Bun.argv[2]!).json();
const base = "/.cms/agents";
const server = Bun.serve({
    hostname: "127.0.0.1",
    port: Number(new URL(config.origin).port),
    maxRequestBodySize: 65536,
    // The Gateway owns per-capability deadlines, including long snapshot transitions.
    idleTimeout: 0,
    async fetch(request) {
        const url = new URL(request.url);
        if (
            ![config.origin, config.controlOrigin, ...(config.extraOrigins ?? [])]
                .map((origin) => new URL(origin).host)
                .includes(url.host)
        ) {
            return new Response(null, { status: 403 });
        }
        return forward(request, `http://127.0.0.1:${Number(new URL(config.origin).port) + 1}`);
    },
});
await Bun.write(join(config.root, "proxy.pid"), String(process.pid));
console.log(`CMS agent interface ready at ${config.origin}${base}`);
process.on("SIGTERM", () => server.stop());

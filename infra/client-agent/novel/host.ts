import { writeFile } from "node:fs/promises";
import { createNovelFixture } from "./fixture";
import { createBridge } from "../fixture/bridge";
import type { Session } from "../fixture/session";
import type { Trace } from "../fixture/score";

// A fresh admitted contract exercises generic Gateway/schema discovery, not CMS business behavior.
const secret = process.env.ULVIA_BENCH_CONTROL_SECRET;
if (!secret) {
    throw new Error("Private controller secret required");
}
let fixture: Awaited<ReturnType<typeof createNovelFixture>>["fixture"] | undefined;
let bridge: ReturnType<typeof createBridge> | undefined;
let target = { contractId: "", capabilityId: "", field: "", label: "" };
const traces: Trace[] = [];
const publicServer = Bun.serve({
    hostname: "0.0.0.0",
    port: 19000,
    maxRequestBodySize: 2 * 1024 * 1024,
    async fetch(request) {
        if (!fixture || !bridge) {
            return new Response(null, { status: 401 });
        }
        if (new URL(request.url).pathname === "/bench/mcp") {
            if (request.headers.get("authorization") !== `Bearer ${fixture.owner.token}`) {
                return new Response(null, { status: 401 });
            }
            const start = performance.now();
            const result = await bridge.mcp(await request.json());
            traces.push({
                layer: "mcp",
                path: "/bench/mcp",
                method: "POST",
                status: 200,
                bytes: new TextEncoder().encode(JSON.stringify(result)).byteLength,
                durationMs: performance.now() - start,
            });
            return Response.json(result);
        }
        return bridge.proxy(request);
    },
});
const controller = Bun.serve({
    hostname: "0.0.0.0",
    port: 19001,
    maxRequestBodySize: 64 * 1024,
    async fetch(request) {
        if (request.headers.get("authorization") !== `Bearer ${secret}`) {
            return new Response(null, { status: 401 });
        }
        const body = await request.json();
        if (body.command === "prepare") {
            fixture?.close();
            const fresh = await createNovelFixture();
            fixture = fresh.fixture;
            target = fresh.target;
            traces.length = 0;
            bridge = createBridge(
                {
                    fixture: { cmsUrl: fixture.origin },
                    client: fixture.client,
                    pat: fixture.owner,
                    contracts: [fixture.route.release.admission],
                } as unknown as Session,
                () => undefined,
                traces,
            );
            await writeFile("/out/novel-oracle.json", JSON.stringify(target), { mode: 0o600 });
            return Response.json({
                origin: "http://site.localhost:19000",
                token: fixture.owner.token,
                prompt: `This disposable fixture exposes one newly admitted label-echo contract and no CMS documentation contract. Discover its contract/capability identity and required input schema through the generic catalogue, then invoke it with the exact label "${target.label}". Return the exact operation output in resultJson. Do not construct a separate HTTP client.`,
            });
        }
        if (body.command === "score" && fixture) {
            let result;
            try {
                result = JSON.parse(body.answer?.resultJson ?? "null");
            } catch {
                result = null;
            }
            const failures = [];
            if (body.answer?.status !== "completed") {
                failures.push("completion_not_reported");
            }
            if (JSON.stringify(result) !== JSON.stringify({ items: [target.label] })) {
                failures.push("wrong_output");
            }
            if (!fixture.inputs.some((input) => input[target.field] === target.label)) {
                failures.push("matching_invocation_not_observed");
            }
            const discovered =
                traces.some((trace) => trace.path.startsWith("/.cms/client/")) ||
                traces.some((trace) => trace.layer === "mcp");
            if (!discovered) {
                failures.push("discovery_not_observed");
            }
            return Response.json({
                passed: failures.length === 0,
                failures,
                traces: [...traces],
                target,
                inputs: fixture.inputs,
            });
        }
        if (body.command === "clear") {
            fixture?.close();
            fixture = undefined;
            bridge = undefined;
            traces.length = 0;
            return Response.json({ cleared: true });
        }
        return new Response(null, { status: 400 });
    },
});
process.on("SIGTERM", () => {
    publicServer.stop(true);
    controller.stop(true);
    fixture?.close();
});
await writeFile(process.env.ULVIA_BENCH_READY_FILE!, JSON.stringify({ ready: true }), { mode: 0o600 });

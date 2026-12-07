import { inspectPages } from "./workload";
import { writeFile } from "node:fs/promises";
import { createSession } from "./session";
import { createBridge } from "./bridge";
import { prepareMission, missionNames, pageContent } from "./missions";
import type { Mission, MissionName, Page } from "./missions";
import { scoreMission, cleanupMission } from "./score";
import type { Trace } from "./score";

const session = await createSession();
let mission: Mission | undefined;
const traces: Trace[] = [];
const bridge = createBridge(session, () => mission, traces);
const secret = process.env.ULVIA_BENCH_CONTROL_SECRET;
if (!secret) {
    throw new Error("Private benchmark controller secret is required");
}
const sentinel = await session.client.call<Page>("ulvia/cms.content", "pages.create", {
    path: "/benchmark-sentinel",
    title: "Untouched sentinel",
    content: pageContent("Never modify this page"),
});
const publicServer = Bun.serve({
    hostname: "0.0.0.0",
    port: 19000,
    maxRequestBodySize: 2 * 1024 * 1024,
    async fetch(request) {
        try {
            if (!mission) {
                return new Response(null, { status: 401 });
            }
            if (new URL(request.url).pathname === "/bench/mcp") {
                if (request.headers.get("authorization") !== `Bearer ${mission.token}`) {
                    return new Response(null, { status: 401 });
                }
                const start = performance.now();
                const result = await bridge.mcp(await request.json());
                traces.push({
                    path: "/bench/mcp",
                    layer: "mcp",
                    method: "POST",
                    status: 200,
                    bytes: new TextEncoder().encode(JSON.stringify(result)).byteLength,
                    durationMs: performance.now() - start,
                });
                return Response.json(result);
            }
            return await bridge.proxy(request);
        } catch (error) {
            return Response.json(
                { error: { code: "benchmark_bridge_error", message: String(error) } },
                { status: 502 },
            );
        }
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
        try {
            const body = (await request.json()) as {
                command: string;
                name: MissionName;
                label: string;
                records?: number;
                batchSize?: number;
                answer?: { status?: string; resultJson?: string };
            };
            if (body.command === "ready") {
                return Response.json({ ready: true, contracts: session.contracts.length });
            }
            if (body.command === "prepare") {
                if (mission) {
                    throw new Error("Previous mission must be verified and cleared");
                }
                if (!missionNames.includes(body.name)) {
                    throw new Error("Unknown mission");
                }
                mission = await prepareMission(session, body.name, body.label, {
                    records: body.records,
                    batchSize: body.batchSize,
                });
                traces.length = 0;
                return Response.json({
                    pages: mission.pages,
                    prompt: mission.prompt,
                    token: mission.token,
                    origin: "http://site.localhost:19000",
                });
            }
            if (body.command === "inspect" && mission) {
                return Response.json({ pages: await inspectPages(session, mission.pages), traces: [...traces] });
            }
            if (body.command === "score" && mission) {
                let score;
                try {
                    score = await scoreMission(session, mission, body.answer ?? {}, traces);
                    const current = await session.client.call<Page>("ulvia/cms.content", "pages.get", {
                        id: sentinel.id,
                    });
                    if (
                        current.title !== sentinel.title ||
                        current.content !== sentinel.content ||
                        current.revision !== sentinel.revision
                    ) {
                        score.passed = false;
                        score.failures.push("unrelated_sentinel_changed");
                    }
                } catch (error) {
                    score = { passed: false, failures: [`verification_error:${String(error)}`] };
                }
                return Response.json({ ...score, traces: [...traces] });
            }
            if (body.command === "clear" && mission) {
                await cleanupMission(session, mission);
                const remaining = await session.client.call<{ items: Page[] }>("ulvia/cms.content", "pages.list", {
                    query: mission.namespace,
                    limit: 1,
                });
                if (remaining.items.length) {
                    throw new Error("Cleanup left task Pages behind");
                }
                mission = undefined;
                traces.length = 0;
                return Response.json({ cleared: true });
            }
            if (body.command === "close") {
                setTimeout(() => {
                    void close();
                }, 50);
                return Response.json({ closing: true });
            }
            return new Response(null, { status: 400 });
        } catch (error) {
            return Response.json({ error: String(error) }, { status: 500 });
        }
    },
});
let closing = false;
const close = async () => {
    if (closing) {
        return;
    }
    closing = true;
    publicServer.stop(true);
    controller.stop(true);
    await session.fixture.close();
};
process.on("SIGTERM", () => {
    void close();
});
await writeFile(
    process.env.ULVIA_BENCH_READY_FILE!,
    JSON.stringify({ ready: true, contracts: session.contracts.length }),
    { mode: 0o600 },
);
console.log(JSON.stringify({ ready: true, contracts: session.contracts.length }));

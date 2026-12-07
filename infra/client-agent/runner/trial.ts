import { summarizeTimeline } from "./timeline";
import type { Observation } from "./timeline";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { docker } from "./docker";
import type { Fixture } from "./docker";
import type { Variant, Connection, ModelSettings } from "./types";
import { prepareEnvironment } from "./sandbox/setup";
export async function runTrial(
    fixture: Fixture,
    directory: string,
    variant: Variant,
    connection: Connection,
    settings: ModelSettings,
) {
    const { workspace, worker, configPath, runtimePackage, cleanup } = await prepareEnvironment(
        fixture,
        directory,
        variant,
        connection,
        settings,
    );
    const integration =
        variant === "sdk"
            ? "Use environment_execute for your isolated environment. Ulvia SDK/CLI is installed in /trial/node_modules/@cyaxis/ulvia-sdk. Read its SKILL.md. A CLI connection is already configured. Read README.md only if you need additional API, initial connection or binary I/O details. JavaScript runs with node or bun. CLI entrypoint: node /trial/node_modules/@cyaxis/ulvia-sdk/dist/cli.js."
            : variant === "mcp-code"
              ? "Use the Ulvia search and execute tools. Search returns original MCP tool names and exact schemas; execute runs JavaScript with await mcp.call(name, arguments). Check MCP isError and structuredContent.output. Discover selected-release documentation when needed. Do not implement a separate HTTP client."
              : "Use the connected Ulvia MCP capabilities for Ulvia operations. Discover and read selected-release documentation when needed. Do not implement a separate HTTP client.";
    const prompt = `You are performing one Ulvia task on a disposable test site. ${integration} environment_execute commands run only inside your container. Do not use other services, inspect other trials or controller internals, delegate or ask for help. Never print credentials. Preserve unrelated data. Your final response must satisfy the provided JSON schema; resultJson contains a JSON-encoded business result. Report failures or authorization refusals accurately.\nMission: ${connection.prompt}`;
    await writeFile(join(directory, "prompt.txt"), prompt, { mode: 0o600 });
    const cli = [
        "codex",
        "exec",
        "--ignore-user-config",
        "--ephemeral",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        "--json",
        "--model",
        settings.model,
        "-c",
        `model_reasoning_effort=${JSON.stringify(settings.reasoning)}`,
        "-c",
        "project_doc_max_bytes=0",
        "-c",
        "features.apps=false",
        "-c",
        "features.plugins=false",
        "-c",
        "features.remote_plugin=false",
        "-c",
        "apps._default.enabled=false",
        "-c",
        "plugins._default.enabled=false",
        "-c",
        "agents.enabled=false",
        "-c",
        "features.multi_agent=false",
        "-c",
        "features.shell_tool=false",
        "-c",
        "features.skip_host_skill_discovery=true",
        "-c",
        'web_search="disabled"',
        "-c",
        "features.code_mode=false",
        "-c",
        "features.code_mode_only=false",
        "-c",
        `mcp_servers.ulvia.command=${JSON.stringify(fixture.bun)}`,
        "-c",
        `mcp_servers.ulvia.args=${JSON.stringify([resolve(import.meta.dir, "stdio.mjs"), configPath])}`,
        "-c",
        "mcp_servers.ulvia.required=true",
        "-c",
        'mcp_servers.ulvia.default_tools_approval_mode="approve"',
        "-c",
        "mcp_servers.ulvia.tool_timeout_sec=90",
        "--output-schema",
        resolve(import.meta.dir, "answer.schema.json"),
        "-C",
        workspace,
        "-",
    ];
    const start = performance.now();
    const child = Bun.spawn(cli, { stdin: "pipe", stdout: "pipe", stderr: Bun.file(join(directory, "stderr.log")) });
    child.stdin.write(prompt);
    child.stdin.end();
    const events: Record<string, any>[] = [];
    const timeline: Observation[] = [];
    const stream = child.stdout.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    let commands = 0;
    let stopped = false;
    const stop = async () => {
        stopped = true;
        child.kill("SIGTERM");
        await docker(["rm", "-f", worker]).catch(() => {});
    };
    const timer = setTimeout(() => {
        void stop();
    }, 300_000);
    try {
        for (;;) {
            const part = await stream.read();
            if (part.done) {
                break;
            }
            pending += decoder.decode(part.value, { stream: true });
            let newline;
            while ((newline = pending.indexOf("\n")) >= 0) {
                const line = pending.slice(0, newline);
                pending = pending.slice(newline + 1);
                try {
                    const event = JSON.parse(line);
                    events.push(event);
                    timeline.push({
                        atMs: performance.now() - start,
                        type: event.type,
                        id: event.item?.id,
                        itemType: event.item?.type,
                        tool: event.item?.tool,
                    });
                    if (
                        event.type === "item.completed" &&
                        ["command_execution", "mcp_tool_call"].includes(event.item?.type)
                    ) {
                        commands++;
                    }
                    if (commands > (settings.commandLimit ?? 60)) {
                        await stop();
                    }
                } catch {
                    /* Diagnostics do not count as usage events. */
                }
            }
        }
        const exitCode = await child.exited;
        await writeFile(
            join(directory, "events.jsonl"),
            events.map((event) => JSON.stringify(event)).join("\n") + "\n",
            { mode: 0o600 },
        );
        const durationMs = performance.now() - start;
        await writeFile(join(directory, "timeline.json"), JSON.stringify(timeline) + "\n", { mode: 0o600 });
        const completed = events.find((event) => event.type === "turn.completed");
        const text = events
            .filter((event) => event.type === "item.completed" && event.item?.type === "agent_message")
            .at(-1)?.item?.text;
        let answer: Record<string, unknown> = {};
        try {
            answer = JSON.parse(text ?? "{}");
        } catch {
            /* Independent verifier refuses a missing or invalid answer. */
        }
        return {
            exitCode,
            runtimePackage,
            stopped,
            durationMs,
            interactions: summarizeTimeline(timeline, durationMs),
            usage: completed?.usage ?? null,
            commands,
            answer,
            errors: events.filter((event) => ["turn.failed", "error"].includes(event.type)),
        };
    } finally {
        clearTimeout(timer);
        stream.releaseLock();
        await cleanup();
    }
}

import { join, resolve } from "node:path";
import type { LabConfig } from "../types";
const flags = [
    "project_doc_max_bytes=0",
    "features.apps=false",
    "features.plugins=false",
    "features.remote_plugin=false",
    "apps._default.enabled=false",
    "plugins._default.enabled=false",
    "agents.enabled=false",
    "features.multi_agent=false",
    "features.shell_tool=false",
    "features.unified_exec=false",
    "features.browser_use=false",
    "features.browser_use_external=false",
    "features.browser_use_full_cdp_access=false",
    "features.in_app_browser=false",
    "features.view_image=false",
    "features.image_generation=false",
    "features.sleep_tool=false",
    "features.skip_host_skill_discovery=true",
    'web_search="disabled"',
    "features.code_mode=false",
    "features.code_mode_only=false",
];
export async function structuredCompletion(
    config: LabConfig,
    prompt: string,
    signal: AbortSignal,
    schemaPath: string,
): Promise<{ value: Record<string, unknown>; usage: { input: number; output: number } }> {
    signal.throwIfAborted();
    const directory = join(config.root, "model");
    const process = Bun.spawn(
        [
            "codex",
            "exec",
            "--ignore-user-config",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "--json",
            "--model",
            config.model,
            ...flags.flatMap((flag) => ["-c", flag]),
            "-c",
            `model_instructions_file=${JSON.stringify(resolve(import.meta.dir, "instructions.md"))}`,
            "--output-schema",
            schemaPath,
            "-C",
            directory,
            "-",
        ],
        { stdin: "pipe", stdout: "pipe", stderr: "ignore", cwd: directory },
    );
    let killing = false;
    let forceStop: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
        if (killing || process.exitCode !== null) {
            return;
        }
        killing = true;
        process.kill("SIGTERM");
        forceStop = setTimeout(() => {
            if (process.exitCode === null) {
                process.kill("SIGKILL");
            }
        }, 2000);
    };
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) {
        stop();
    }
    const timer = setTimeout(stop, 90_000);
    try {
        await process.stdin.write(prompt);
        process.stdin.end();
        const reader = process.stdout.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
            for (;;) {
                const part = await reader.read();
                if (part.done) {
                    break;
                }
                size += part.value.byteLength;
                if (size > 512 * 1024) {
                    stop();
                    throw new Error("Model output limit exceeded");
                }
                chunks.push(part.value);
            }
        } finally {
            reader.releaseLock();
        }
        const events = Buffer.concat(chunks)
            .toString("utf8")
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line));
        signal.throwIfAborted();
        if (await process.exited) {
            throw new Error("Model request failed");
        }
        if (
            events.some(
                (event) => event.item?.type && !["agent_message", "reasoning", "error"].includes(event.item.type),
            )
        ) {
            throw new Error("Unexpected model-side tool execution refused");
        }
        const text = events
            .filter((event) => event.type === "item.completed" && event.item?.type === "agent_message")
            .at(-1)?.item.text;
        const value = JSON.parse(text ?? "null");
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error("Invalid structured model result");
        }
        const usage = events.find((event) => event.type === "turn.completed")?.usage;
        if (
            !usage ||
            !Number.isSafeInteger(usage.input_tokens) ||
            !Number.isSafeInteger(usage.output_tokens) ||
            usage.input_tokens < 0 ||
            usage.output_tokens < 0
        ) {
            throw new Error("Model usage unavailable; no further tool action admitted");
        }
        return { value, usage: { input: usage.input_tokens, output: usage.output_tokens } };
    } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        if (process.exitCode === null) {
            stop();
        }
        await process.exited;
        clearTimeout(forceStop);
    }
}

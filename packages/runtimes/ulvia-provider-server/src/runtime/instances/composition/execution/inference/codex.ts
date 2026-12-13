import { env } from "node:process";
import { join, resolve } from "node:path";
import { parseCodexCompletion, collectCodexStderr, CodexModelFailure } from "./codexResult";
import type { CodexDiagnostic } from "./codexResult";
type ModelConfig = { root: string; model: string };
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
    config: ModelConfig,
    prompt: string,
    signal: AbortSignal,
    schemaPath: string,
    imageFiles: readonly string[] = [],
    diagnostic: (details: CodexDiagnostic) => void = () => {},
): Promise<{ value: Record<string, unknown>; usage: { input: number; output: number } }> {
    signal.throwIfAborted();
    const started = Date.now();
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
            ...imageFiles.flatMap((file) => ["--image", file]),
            "--output-schema",
            schemaPath,
            "-C",
            directory,
            "-",
        ],
        {
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
            cwd: directory,
            env: Object.fromEntries(
                [
                    "PATH",
                    "HOME",
                    "CODEX_HOME",
                    "XDG_CONFIG_HOME",
                    "XDG_CACHE_HOME",
                    "LANG",
                    "LC_ALL",
                    "SSL_CERT_FILE",
                    "SSL_CERT_DIR",
                    "NODE_EXTRA_CA_CERTS",
                    "HTTPS_PROXY",
                    "HTTP_PROXY",
                    "ALL_PROXY",
                    "NO_PROXY",
                    "https_proxy",
                    "http_proxy",
                    "all_proxy",
                    "no_proxy",
                ].flatMap((name) => (env[name] === undefined ? [] : [[name, env[name]!]])),
            ),
        },
    );
    const stderr = collectCodexStderr(process.stderr);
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
        const exitCode = await process.exited;
        const errors = await stderr;
        if (signal.aborted) {
            throw new CodexModelFailure({
                reason: signal.reason?.name === "TimeoutError" ? "timeout" : "interrupted",
                exitCode,
                eventTypes: [],
                stderrBytes: errors.bytes,
                elapsedMs: Date.now() - started,
            });
        }
        return parseCodexCompletion(Buffer.concat(chunks).toString("utf8"), exitCode, errors);
    } catch (error) {
        if (error instanceof CodexModelFailure) {
            diagnostic(error.diagnostic);
        }
        throw error;
    } finally {
        signal.removeEventListener("abort", stop);
        if (process.exitCode === null) {
            stop();
        }
        await process.exited;
        await stderr;
        clearTimeout(forceStop);
    }
}
